import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Decoder, Stream } from "@garmin/fitsdk";
import { legacy, queue, serve } from "../index.ts";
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
      get: (k) =>
        !files.has(k)
          ? null
          : {
              body: files.get(k),
              arrayBuffer: () => files.get(k),
              json: () => JSON.parse(files.get(k)),
            },
    },
    SYNC: { send: (id) => queued.push(id) },
  };
  const api = async (path, body, token = "phone") =>
    legacy(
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
    ) ?? new Response(null, { status: 401 });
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
test("MCP initialization advertises Crank as the connector title", async () => {
  const { api } = setup();
  const response = await api(
    "mcp",
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "1" },
      },
    },
    "agent"
  );
  const { serverInfo } = (await response.json()).result;
  assert.equal(serverInfo.name, "crank");
  assert.equal(serverInfo.title, "Crank");
  assert.deepEqual(serverInfo.icons, [
    {
      src: "https://test/favicon.png",
      mimeType: "image/png",
      sizes: ["192x192"],
    },
  ]);
});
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
  const d = new Decoder(
    Stream.fromByteArray(files.get("riders/original/ride-123.fit"))
  );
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
    db.prepare("select token from integrations").get().token,
    "example"
  );
  await api("ride", ride);
  await api("ride", { ...ride, id: "ride-456", sim: true });
  assert.deepEqual(queued, [{ rider: "original", id: ride.id, revision: 1 }]);
  let retries = 0;
  const batch = {
    messages: [
      {
        body: queued[0],
        attempts: 1,
        retry() {
          retries++;
        },
      },
    ],
  };
  await queue(batch, e);
  assert.equal(retries, 1);
  await queue(batch, e);
  await queue(batch, e);
  assert.equal(uploads, 2);
  assert.equal(
    db.prepare("select status from recordings where id=?").get(ride.id).status,
    "Synced"
  );
});

const ride = (power) => ({
  id: "ride-111",
  name: "R" + power,
  sim: false,
  ftp: 250,
  started: Date.now(),
  samples: [[0, power, 70, 120, 200, 0]],
});
function account(e, rider) {
  return async (path, body) =>
    serve(
      new Request("https://test/" + path, {
        method: body ? "POST" : "GET",
        body: JSON.stringify(body),
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
      }),
      e,
      rider
    );
}
test("separate personal plans, files, MCP activity access, credentials and export jobs", async (t) => {
  const { e, files, queued } = setup();
  const a = account(e, "one"),
    b = account(e, "two");
  await a("ftp", { ftp: 278, version: 0, rider: "two" });
  assert.equal((await b("state").then((r) => r.json())).plan.ftp, 200);
  await a("ride", ride(250));
  assert.equal((await b("ride/ride-111")).status, 404);
  const getLap = (client) =>
    client("mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_training", arguments: { activity: "ride-111" } },
    })
      .then((r) => r.json())
      .then((r) => r.result);
  assert.equal((await getLap(b)).isError, true);
  await b("ride", ride(144));
  assert.equal((await getLap(b)).structuredContent.laps[0].power, 144);
  assert.equal((await getLap(a)).structuredContent.laps[0].power, 250);
  assert.equal(files.size, 4);
  const sent = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.includes("/activities"))
      sent.push([
        new URL(url).searchParams.get("external_id"),
        atob(init.headers.Authorization.slice(6)),
        new Decoder(
          Stream.fromByteArray(
            new Uint8Array(await init.body.get("file").arrayBuffer())
          )
        ).read().messages.recordMesgs[0].power,
      ]);
    return Response.json({});
  });
  await a("intervals", { key: "one-key" });
  await b("intervals", { key: "two-key" });
  await a("intervals", { key: "" });
  await queue({ messages: queued.map((body) => ({ body, attempts: 5 })) }, e);
  assert.deepEqual(sent, [["two-ride-111", "API_KEY:two-key", 144]]);
  assert.equal(
    (await a("state").then((r) => r.json())).rides[0].status,
    "Saved"
  );
});
test("single rider import is repeatable and retains old file access only for the original account", async () => {
  const { db, files, api, e } = setup();
  db.exec(
    "CREATE TABLE plan(id INTEGER PRIMARY KEY, version INTEGER,data TEXT); CREATE TABLE rides(id TEXT PRIMARY KEY,summary TEXT,status TEXT,started INTEGER); CREATE TABLE config(id INTEGER PRIMARY KEY,token TEXT);"
  );
  db.prepare("INSERT INTO plan VALUES(1,5,?)").run(
    JSON.stringify({ ...initial, ftp: 267 })
  );
  db.prepare("INSERT INTO rides VALUES(?,?,?,?)").run(
    "ride-111",
    JSON.stringify({ id: "ride-111" }),
    "Synced",
    1
  );
  files.set("ride-111.json", JSON.stringify(ride(207)));
  const migrate = () =>
    db.exec(readFileSync("migrations/import-single-rider.sql", "utf8"));
  migrate();
  assert.equal((await api("state")).status, 200);
  assert.equal((await api("state").then((r) => r.json())).plan.ftp, 267);
  assert.equal((await api("ride/ride-111")).status, 200);
  await api("ftp", { version: 5, ftp: 270 });
  migrate();
  assert.equal((await api("state").then((r) => r.json())).plan.ftp, 270);
  assert.equal((await account(e, "other")("ride/ride-111")).status, 404);
});
