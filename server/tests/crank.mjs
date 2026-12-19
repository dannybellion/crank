import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Decoder, Stream } from "@garmin/fitsdk";
import service from "../index.ts";
import { initial, stats, target } from "../../mobile/training.ts";
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("schema.sql", "utf8"));
  const files = new Map(),
    queued = [];
  const e = {
    APP: "phone",
    MCP: "agent",
    VAULT: btoa("1".repeat(32)),
    DB: {
      prepare(sql) {
        const s = db.prepare(sql);
        let args = [];
        return {
          bind(...v) {
            args = v;
            return this;
          },
          first(k) {
            let r = s.get(...args);
            return k ? r?.[k] : r;
          },
          all() {
            return { results: s.all(...args) };
          },
          run() {
            return { meta: s.run(...args) };
          },
        };
      },
    },
    FILES: {
      put: (k, v) => files.set(k, v),
      get: (k) => ({
        arrayBuffer: () => files.get(k),
        json: () => JSON.parse(files.get(k)),
      }),
    },
    SYNC: { send: (id) => queued.push(id) },
  };
  const api = async (path, body, token = "phone") =>
    service.fetch(
      new Request("https://test/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
      e
    );
  const tool = async (name, input) =>
    (
      await (
        await api(
          "mcp",
          {
            jsonrpc: "2.0",
            method: "tools/call",
            id: 1,
            params: { name, arguments: input },
          },
          "agent"
        )
      ).json()
    ).result;
  return { api, tool, e, db, files, queued };
}
test("starter durations, ramps and FTP scaling", () => {
  assert.deepEqual(
    initial.workouts.map((w) => stats(w, 200).seconds),
    [1800, 2520, 1800]
  );
  assert.equal(target({ seconds: 60, ramp: [50, 100] }, 270, 59), 270);
  assert.equal(target({ seconds: 60, watts: 110 }, 270, 59), 110);
});
test("separate client capabilities and atomic MCP planning", async () => {
  const { api, tool } = setup();
  assert.equal((await api("state", undefined, "agent")).status, 401);
  assert.equal((await api("mcp", {})).status, 401);
  const date = "2026-12-22";
  const w = {
    name: "Pyramid",
    date,
    steps: [
      {
        repeat: 2,
        steps: [
          {
            repeat: 3,
            steps: [
              { seconds: 30, ftp: 110 },
              { seconds: 30, ftp: 50 },
            ],
          },
        ],
      },
    ],
  };
  const preview = await tool("save_workout", { ...w, preview: true });
  assert.equal(preview.structuredContent.result.seconds, 360);
  assert.equal(
    (await tool("find_workouts", {})).structuredContent.workouts.length,
    3
  );
  const saved = await tool("save_workout", { ...w, version: 0 });
  const { id, session } = saved.structuredContent.result;
  assert.equal(
    (await tool("save_workout", { ...w, version: 0 })).isError,
    true
  );
  assert.equal(
    (
      await tool("save_workout", {
        ...w,
        steps: [{ ftp: 80, seconds: 10, watts: 30 }],
      })
    ).isError,
    true
  );
  assert.equal(
    (await tool("find_workouts", { id })).structuredContent.workouts[0].steps
      .length,
    12
  );
  await tool("save_workout", {
    id,
    name: "Changed",
    steps: [{ watts: 90, seconds: 30 }],
  });
  const move = { action: "move", date: "2026-12-23", session };
  assert.equal(
    (
      await tool("plan_training", {
        changes: [move, { action: "remove", session: "missing" }],
      })
    ).isError,
    true
  );
  const read = async () =>
    (await tool("get_training", { from: date, to: "2026-12-30" }))
      .structuredContent.sessions;
  assert.equal((await read())[0].date, date);
  await tool("plan_training", { changes: [move] });
  assert.equal((await read())[0].name, "Pyramid");
  assert.equal((await read())[0].date, move.date);
});
test("FIT round trip, queued sync, retries, no simulation exports", async (t) => {
  const { api, e, db, files, queued } = setup();
  const ride = {
    name: "Test",
    ftp: 240,
    id: "ride-123",
    sim: false,
    started: Date.now(),
    samples: [
      [0, 220, 81, 138, 220, 0],
      [1, 225, 80, 140, 220, 0],
      [8, 110, 85, 133, 115, 1],
    ],
  };
  assert.ok((await api("ride", ride)).ok);
  const d = new Decoder(Stream.fromByteArray(files.get("ride-123.fit")));
  assert.ok(d.checkIntegrity());
  const { messages, errors } = d.read();
  assert.equal(errors.length, 0);
  assert.equal(messages.recordMesgs[1].power, 225);
  assert.equal(messages.lapMesgs.length, 2);
  assert.equal(messages.sessionMesgs[0].totalElapsedTime, 9);
  assert.equal(messages.sessionMesgs[0].totalTimerTime, 3);
  let uploads = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.includes("/activities")) {
      uploads++;
      assert.equal(init.body.get("file").name, "ride-123.fit");
      if (uploads === 1) return new Response("", { status: 503 });
    }
    return Response.json({ id: "ok" });
  });
  assert.ok((await api("intervals", { key: "example" })).ok);
  assert.notEqual(
    db.prepare("select token from config").get().token,
    "example"
  );
  await api("ride", ride);
  await api("ride", { ...ride, id: "ride-456", sim: true });
  assert.deepEqual(queued, [ride.id]);
  let retries = 0;
  const batch = {
    messages: [
      {
        body: ride.id,
        attempts: 1,
        retry() {
          retries++;
        },
      },
    ],
  };
  await service.queue(batch, e);
  assert.equal(retries, 1);
  await service.queue(batch, e);
  await service.queue(batch, e);
  assert.equal(uploads, 2);
  assert.equal(
    db.prepare("select status from rides where id=?").get(ride.id).status,
    "Synced"
  );
});
