import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { stats } from "../mobile/training.ts";
import { read, edit, save, changes, range, search } from "./plan.ts";
import { encode, ride, type Ride } from "./fit.ts";
type Env = {
  DB: D1Database;
  FILES: R2Bucket;
  SYNC: Queue<string>;
  APP: string;
  MCP: string;
  VAULT: string;
};
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
async function activities(e: Env) {
  const rows = await e.DB.prepare(
    "select summary,status from rides order by started desc"
  ).all<any>();
  return rows.results.map((r) => ({
    ...JSON.parse(r.summary),
    status: r.status,
  }));
}
async function tools(req: Request, e: Env) {
  const server = new McpServer({ name: "crank", version: "1.0.0" });
  function register(
    name: string,
    description: string,
    inputSchema: z.ZodRawShape,
    readOnlyHint: boolean,
    fn: (a: any) => Promise<any>
  ) {
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint,
          openWorldHint: false,
          destructiveHint: !readOnlyHint,
        },
      },
      async (a) => {
        try {
          const data = await fn(a);
          return {
            content: [{ type: "text", text: JSON.stringify(data) }],
            structuredContent: data,
          };
        } catch (err) {
          return {
            isError: true,
            content: [{ type: "text", text: String(err) }],
          };
        }
      }
    );
  }
  register(
    "get_training",
    "Read FTP in watts, scheduled sessions and completed indoor rides. Dates inclusive, default last 30 and next 30 days.",
    range,
    true,
    async (a) => {
      if (a.activity) {
        const r = await e.FILES.get(a.activity + ".json");
        if (!r) throw Error("Unknown ride");
        const data = await r.json<Ride>();
        const laps: Record<number, number[][]> = {};
        for (const s of data.samples) (laps[s[5]] ??= []).push(s);
        return {
          name: data.name,
          ftp: data.ftp,
          laps: Object.values(laps).map((l) => {
            const avg = (i: number) =>
              Math.round(l.reduce((n, s) => n + s[i], 0) / l.length);
            return {
              seconds: l.length,
              power: avg(1),
              rpm: avg(2),
              hr: avg(3),
              target: avg(4),
            };
          }),
        };
      }
      const { version, plan } = await read(e.DB);
      const day = (n: number) =>
        new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
      const within = (d: string) =>
        d >= (a.from ?? day(-30)) && d <= (a.to ?? day(30));
      return {
        version,
        ftp: plan.ftp,
        sessions: plan.sessions
          .filter((s) => within(s.date))
          .map((s) => ({
            id: s.id,
            date: s.date,
            workout: s.workout.id,
            name: s.workout.name,
            ...stats(s.workout, plan.ftp),
          })),
        activities: (await activities(e)).filter((r) =>
          within(new Date(r.started).toISOString().slice(0, 10))
        ),
      };
    }
  );
  register(
    "find_workouts",
    "Search reusable workout summaries by name or get full steps by id.",
    search,
    true,
    async (a) => {
      const { version, plan } = await read(e.DB);
      return {
        version,
        workouts: plan.workouts
          .filter((w) =>
            a.id
              ? w.id === a.id
              : w.name.toLowerCase().includes(a.query?.toLowerCase() ?? "")
          )
          .map((w) => ({
            ...w,
            steps: a.id ? w.steps : undefined,
            ...stats(w, plan.ftp),
          })),
      };
    }
  );
  register(
    "save_workout",
    "Save or revise one reusable workout and optionally schedule it. Existing calendar entries retain their original steps. Preview validates without writing.",
    save,
    false,
    (a) => edit(e.DB, "save", a)
  );
  register(
    "plan_training",
    "Atomically schedule, move, replace or remove calendar sessions. Use latest version to prevent duplicate retries. Preview validates without writing.",
    changes,
    false,
    (a) => edit(e.DB, "plan", a)
  );
  const t = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });
  await server.connect(t);
  return t.handleRequest(req);
}
async function vault(e: Env) {
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(e.VAULT), (c) => c.charCodeAt(0)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}
async function protect(e: Env, key: string) {
  if (!key) return "";
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await vault(e),
    new TextEncoder().encode(key)
  );
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(sealed)));
}
async function token(e: Env) {
  const raw = await e.DB.prepare(
    "select token from config where id=1"
  ).first<string>("token");
  if (!raw) return "";
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12) },
      await vault(e),
      bytes.slice(12)
    )
  );
}
const auth = (key: string) => ({
  Authorization: "Basic " + btoa("API_KEY:" + key),
});
const base = "https://intervals.icu/api/v1/athlete/0";
async function enqueue(e: Env, id: string) {
  const r = await e.DB.prepare(
    "update rides set status='Queued' where id=? and status not in ('Synced','Simulation')"
  )
    .bind(id)
    .run();
  if (r.meta.changes) await e.SYNC.send(id);
}
async function api(req: Request, e: Env) {
  const path = new URL(req.url).pathname;
  if (
    !e.APP ||
    !e.MCP ||
    req.headers.get("Authorization") !==
      "Bearer " + (path === "/mcp" ? e.MCP : e.APP)
  )
    return json({ error: "Pair Crank in Settings" }, 401);
  if (path === "/mcp") return tools(req, e);
  if (req.method === "GET") {
    if (path === "/state")
      return json({
        ...(await read(e.DB)),
        rides: await activities(e),
        connected: Boolean(await token(e)),
      });
    if (/^\/ride\/[a-zA-Z0-9-]+$/.test(path)) {
      const file = await e.FILES.get(path.slice(6) + ".json");
      return file ? new Response(file.body) : json({}, 404);
    }
  }
  if (req.method !== "POST") return json({}, 404);
  const a: any = await req.json();
  if (path === "/ftp" || path === "/plan") delete a.preview;
  if (path === "/plan" || path === "/ftp")
    return json(await edit(e.DB, path.slice(1), a));
  if (path === "/intervals") {
    const key = z.string().trim().max(256).parse(a.key);
    if (key) {
      const res = await fetch(base, { headers: auth(key) });
      if (!res.ok)
        return json({ error: "Intervals.icu rejected the API key" }, 400);
    }
    await e.DB.prepare("insert or replace into config values(1,?)")
      .bind(await protect(e, key))
      .run();
    if (key)
      for (const r of await activities(e))
        if (["Failed", "Saved"].includes(r.status)) await enqueue(e, r.id);
    return json({ connected: !!key });
  }
  if (path === "/retry") {
    await enqueue(e, a.id);
    return json({ ok: true });
  }
  if (path === "/ride") {
    const r = ride.parse(a);
    const { samples, ...info } = r;
    const avg = Math.round(
      samples.reduce((n, s) => n + s[1], 0) / samples.length
    );
    const summary = { ...info, avg, seconds: samples.length };
    const existing = await e.DB.prepare("select status from rides where id=?")
      .bind(r.id)
      .first();
    if (!existing) {
      await e.FILES.put(r.id + ".json", JSON.stringify(r));
      await e.FILES.put(r.id + ".fit", encode(r));
      await e.DB.prepare("insert or ignore into rides values(?,?,?,?)")
        .bind(
          r.id,
          JSON.stringify(summary),
          r.sim ? "Simulation" : "Saved",
          r.started
        )
        .run();
    }
    if (
      !r.sim &&
      (await token(e)) &&
      (!existing || existing.status === "Saved")
    )
      await enqueue(e, r.id);
    return json({ ok: true });
  }
  return json({}, 404);
}
export default {
  async fetch(req: Request, e: Env) {
    try {
      return await api(req, e);
    } catch (err) {
      if (!(err instanceof z.ZodError)) console.error(err instanceof Error ? err.message : "Request failed");
      return json(
        {
          error:
            err instanceof z.ZodError
              ? err.issues[0].message
              : "Could not save. Refresh and try again.",
        },
        400
      );
    }
  },
  async queue(batch: MessageBatch<string>, e: Env) {
    for (const m of batch.messages) {
      const id = m.body;
      const row = await e.DB.prepare("select * from rides where id=?")
        .bind(id)
        .first<any>();
      if (!row || ["Synced", "Simulation"].includes(row.status)) continue;
      try {
        const key = await token(e);
        if (!key) throw Error();
        const file = await e.FILES.get(id + ".fit");
        if (!file) throw Error();
        const body = new FormData();
        body.set("file", new Blob([await file.arrayBuffer()]), id + ".fit");
        const res = await fetch(
          base +
            "/activities?name=" +
            encodeURIComponent(JSON.parse(row.summary).name) +
            "&external_id=" +
            id,
          { method: "POST", headers: auth(key), body }
        );
        if (!res.ok) throw Error();
        const response: any = await res.json();
        if (response?.error) throw Error();
        await e.DB.prepare("update rides set status='Synced' where id=?")
          .bind(id)
          .run();
      } catch {
        if (m.attempts < 5) m.retry({ delaySeconds: 30 * m.attempts });
        else
          await e.DB.prepare("update rides set status='Failed' where id=?")
            .bind(id)
            .run();
      }
    }
  },
};
