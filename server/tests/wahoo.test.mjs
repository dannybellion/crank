import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  Miniflare,
  convertV4MiniflareOptions,
  Response as WorkerResponse,
} from "miniflare";
import { readFileSync } from "node:fs";
import { Encoder, Profile } from "@garmin/fitsdk";
import { decode } from "../wahoo.ts";

const origin = "https://crank.test";
const hour = 3600000,
  day = 24 * hour;
// Whole seconds, as FIT stores them.
const now = Math.floor(Date.now() / 1000) * 1000;

function fit(started, rows, { sport = "cycling", ftp, laps = [0] } = {}) {
  const e = new Encoder(),
    m = Profile.MesgNum;
  const at = (s) => new Date(started + s * 1000);
  e.onMesg(m.FILE_ID, {
    type: "activity",
    manufacturer: "wahooFitness",
    product: 1,
    timeCreated: at(0),
  });
  for (const [s, power, cadence, heartRate] of rows)
    e.onMesg(m.RECORD, {
      timestamp: at(s),
      positionLat: 612000000,
      positionLong: -1500000,
      ...(power == null ? {} : { power }),
      cadence,
      heartRate,
    });
  const timestamp = at(rows.at(-1)[0]);
  for (const s of laps) e.onMesg(m.LAP, { timestamp, startTime: at(s) });
  e.onMesg(m.SESSION, {
    timestamp,
    startTime: at(0),
    sport,
    ...(ftp ? { thresholdPower: ftp } : {}),
  });
  return e.close();
}
const steady = (seconds, power = 180) =>
  Array.from({ length: seconds }, (_, s) => [s, power, 85, 140]);
const buffer = (u) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);

test("a ride file becomes one-second rows without positions", () => {
  const rows = [
    [0, 100, 80, 120],
    [1, 110, 81, 121],
    // Two readings lost, then a two-minute stop.
    [4, 140, 84, 124],
    [124, 90, 70, 110],
    [125, 95, 71, 111],
  ];
  const ride = decode(buffer(fit(now, rows, { ftp: 262, laps: [0, 124] })));
  assert.deepEqual(ride, {
    started: now,
    elapsed: 126,
    samples: [
      [0, 100, 80, 120, 0, 0],
      [1, 110, 81, 121, 0, 0],
      [2, 110, 81, 121, 0, 0],
      [3, 110, 81, 121, 0, 0],
      [4, 140, 84, 124, 0, 0],
      [124, 90, 70, 110, 0, 1],
      [125, 95, 71, 111, 0, 1],
    ],
  });
  assert.equal(decode(buffer(fit(now, rows, { sport: "running" }))), null);
  assert.equal(decode(new TextEncoder().encode("not a ride").buffer), null);
  const unmeasured = decode(buffer(fit(now, [[0, null, 80, 120]])));
  assert.deepEqual(unmeasured.samples, [[0, 0, 80, 120, 0, 0]]);
});

test("connect, fetch older rides, receive new ones, skip copies and disconnect", async (t) => {
  // Newest first, as Wahoo lists them.
  const workouts = [
    { id: 90, type: 0, ago: -day },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: 50 - i,
      type: i === 3 ? 1 : 15,
      ago: (i + 2) * day,
    })),
    { id: 3, type: 0, ago: 400 * day },
  ].map((w) => ({
    ...w,
    row: {
      id: w.id,
      name: "Ride " + w.id,
      starts: new Date(now - w.ago).toISOString(),
      workout_type_id: w.type,
    },
  }));
  const files = Object.fromEntries(
    workouts.map((w) => [
      w.id,
      fit(now - w.ago, steady(1500), { ftp: w.id === 50 ? 250 : undefined }),
    ])
  );
  files[60] = fit(now - 5 * hour, steady(1800));
  files[61] = fit(now - 3 * hour + 60000, steady(1800));
  files[62] = fit(now - 26 * hour, steady(1800));
  const calls = [];
  let refused = false,
    down = false,
    issued = 0;
  const bundle = await build({
    entryPoints: ["worker.ts"],
    bundle: true,
    write: false,
    external: ["node:*", "cloudflare:*"],
    platform: "neutral",
    loader: { ".bin": "binary" },
    conditions: ["worker", "workerd", "browser"],
    mainFields: ["module", "main"],
    format: "esm",
  });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: "2026-10-01",
      compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
      d1Databases: ["DB"],
      r2Buckets: ["FILES"],
      kvNamespaces: ["OAUTH_KV"],
      bindings: {
        APP: "phone",
        PUBLIC_ORIGIN: origin,
        WAHOO_CLIENT_ID: "client",
        WAHOO_CLIENT_SECRET: "hush",
        WAHOO_WEBHOOK_TOKEN: "hook",
      },
      outboundService: async (req) => {
        const u = new URL(req.url);
        if (u.origin === "https://cdn.test")
          return down
            ? new WorkerResponse(null, { status: 503 })
            : new WorkerResponse(files[u.pathname.slice(1)]);
        assert.equal(u.origin, "https://api.wahooligan.com");
        calls.push(req.method + " " + u.pathname + u.search);
        if (u.pathname === "/oauth/token") {
          const p = new URLSearchParams(await req.text());
          assert.equal(p.get("client_secret"), "hush");
          if (refused || (p.get("code") ?? "good") !== "good")
            return new WorkerResponse(null, { status: 401 });
          issued++;
          return WorkerResponse.json({
            access_token: "access" + issued,
            refresh_token: "refresh" + issued,
            expires_in: 7200,
          });
        }
        assert.equal(
          req.headers.get("Authorization"),
          "Bearer access" + issued
        );
        if (u.pathname === "/v1/user") return WorkerResponse.json({ id: 7 });
        if (u.pathname === "/v1/permissions")
          return new WorkerResponse(null, { status: 204 });
        if (u.pathname === "/v1/workouts") {
          const from = (u.searchParams.get("page") - 1) * 10;
          return WorkerResponse.json({
            workouts: workouts
              .slice(from, from + 10)
              .map((w) => ({ ...w.row, workout_summary: null })),
          });
        }
        const id = +u.pathname.split("/").at(-1);
        return WorkerResponse.json({
          ...workouts.find((w) => w.id === id).row,
          workout_summary: { file: { url: "https://cdn.test/" + id } },
        });
      },
    })
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  for (const sql of readFileSync("schema.sql", "utf8")
    .replace(/^--.*$/gm, "")
    .split(";"))
    if (sql.trim()) await db.prepare(sql).run();
  const app = async (path, body) =>
    mf.dispatchFetch(origin + "/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer phone",
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
    });
  const state = async () => (await app("state")).json();
  const ids = async () => (await state()).rides.map((r) => r.id);
  const worker = await mf.getWorker();
  const hook = (id, starts, over = {}) =>
    mf.dispatchFetch(origin + "/wahoo/webhook", {
      method: "POST",
      body: JSON.stringify({
        event_type: "workout_summary",
        webhook_token: "hook",
        user: { id: 7 },
        workout_summary: {
          file: { url: "https://cdn.test/" + id },
          workout: {
            id,
            name: "Lunch ride",
            starts: new Date(starts).toISOString(),
            workout_type_id: 15,
          },
        },
        ...over,
      }),
    });

  assert.equal((await state()).wahoo, "off");
  assert.equal(
    (
      await mf.dispatchFetch(origin + "/wahoo/connect", {
        method: "POST",
        body: "{}",
      })
    ).status,
    401
  );
  const { url } = await (await app("wahoo/connect", {})).json();
  const login = new URL(url);
  assert.equal(
    login.searchParams.get("redirect_uri"),
    origin + "/wahoo/callback"
  );
  assert.equal(
    login.searchParams.get("scope"),
    "user_read workouts_read offline_data"
  );
  const back = origin + "/wahoo/callback?code=good&state=";
  assert.equal((await mf.dispatchFetch(back + "guess")).status, 400);
  const link = back + login.searchParams.get("state");
  assert.equal((await mf.dispatchFetch(link)).status, 200);
  assert.equal((await mf.dispatchFetch(link)).status, 400);

  // The first page has a future plan and a run, which aren't fetched.
  const page = () => db.prepare("SELECT page FROM wahoo").first("page");
  for (let i = 0; i < 50 && (await page()) !== 2; i++)
    await new Promise((r) => setTimeout(r, 100));
  assert.equal((await ids()).length, 8);
  assert.equal((await state()).wahoo, "importing");
  assert(!calls.some((c) => /workouts\/(90|47)$/.test(c)));
  await worker.scheduled();
  // The second page ends with a ride from before the past year.
  const { rides, wahoo, plan } = await state();
  assert.equal(wahoo, "on");
  assert.equal(rides.length, 11);
  assert.deepEqual(
    [
      rides[0].id,
      rides[0].ftp,
      rides[0].seconds,
      rides[0].avg,
      rides[0].source,
    ],
    // The file says 250 W, but bike computers are often out of date.
    ["wahoo-50", plan.ftp, 1500, 180, "wahoo"]
  );
  assert.notEqual(plan.ftp, 250);
  const saved = await (await app("ride/wahoo-50")).json();
  assert.equal(saved.samples.length, 1500);
  assert.equal(saved.samples[0].length, 6);
  const before = calls.length;
  await worker.scheduled();
  assert.equal(calls.length, before);

  // New rides.
  assert.equal((await hook(60, now, { webhook_token: "guess" })).status, 401);
  assert.equal((await hook(60, now, { user: { id: 8 } })).status, 200);
  assert(!(await ids()).includes("wahoo-60"));
  down = true;
  assert.notEqual((await hook(60, now)).status, 200);
  down = false;
  assert.equal((await hook(60, now)).status, 200);
  assert.equal((await hook(60, now)).status, 200);
  assert.equal((await ids()).filter((id) => id === "wahoo-60").length, 1);
  assert.equal(calls.length, before);

  // Crank's own recording wins, whichever arrives first.
  const own = (id, started, sim = false) =>
    app("ride", {
      id,
      name: "Zone 2",
      started,
      ftp: 200,
      sim,
      samples: steady(1800).map((s) => [...s, 180, 0]),
    });
  await own("ride-first", now - 3 * hour);
  await hook(61, now);
  assert(!(await ids()).includes("wahoo-61"));
  await hook(62, now);
  assert((await ids()).includes("wahoo-62"));
  await own("ride-practice", now - 26 * hour, true);
  assert((await ids()).includes("wahoo-62"));
  await own("ride-later", now - 26 * hour + 30000);
  assert(!(await ids()).includes("wahoo-62"));
  assert((await ids()).includes("ride-later"));

  // A week on, the sign-in is renewed. If Wahoo refuses, the app says so.
  await db.prepare("UPDATE wahoo SET checked=0,expires=0").run();
  await worker.scheduled();
  // Two weeks of rides can take more than one page.
  await worker.scheduled();
  assert.equal(issued, 2);
  assert.equal((await state()).wahoo, "on");
  refused = true;
  await db.prepare("UPDATE wahoo SET checked=0,expires=0").run();
  await worker.scheduled();
  assert.equal((await state()).wahoo, "expired");
  refused = false;

  const again = new URL((await (await app("wahoo/connect", {})).json()).url);
  await mf.dispatchFetch(back + again.searchParams.get("state"));
  await app("wahoo/disconnect", {});
  assert(calls.includes("DELETE /v1/permissions"));
  assert.equal((await state()).wahoo, "off");
  assert((await ids()).includes("wahoo-50"));
});

test("a long ride is read quickly", () => {
  const file = buffer(fit(now, steady(5 * 3600)));
  const start = performance.now();
  assert.equal(decode(file).samples.length, 5 * 3600);
  const took = performance.now() - start;
  assert(took < 5000);
});
