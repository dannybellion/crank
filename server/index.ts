import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { stats } from "../mobile/training.ts";
import { read, edit, save, changes, range, search } from "./plan.ts";
import { encode, ride, type Ride } from "./fit.ts";
type Job = { rider: string; id: string; revision: number };
export type Env = {
  DB: D1Database;
  FILES: R2Bucket;
  SYNC: Queue<Job>;
  APP?: string;
  MCP?: string;
  VAULT: string;
};
export const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
type Account = Env & { rider: string };
async function activities(e: Account) {
  const rows = await e.DB.prepare(
    "select summary,status from recordings where rider=? order by started desc"
  )
    .bind(e.rider)
    .all<any>();
  return rows.results.map((r) => ({
    ...JSON.parse(r.summary),
    status: r.status,
  }));
}
async function tools(req: Request, e: Account) {
  const server = new McpServer({
    name: "crank",
    title: "Crank",
    icons: [
      {
        src: new URL("/favicon.png", req.url).href,
        mimeType: "image/png",
        sizes: ["192x192"],
      },
    ],
    version: "1.0.0",
  });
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
        const r = await recording(e, a.activity);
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
      const { version, plan } = await read(e.DB, e.rider);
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
      const { version, plan } = await read(e.DB, e.rider);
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
    (a) => edit(e.DB, e.rider, "save", a)
  );
  register(
    "plan_training",
    "Atomically schedule, move, replace or remove calendar sessions. Use latest version to prevent duplicate retries. Preview validates without writing.",
    changes,
    false,
    (a) => edit(e.DB, e.rider, "plan", a)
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
async function integration(e: Account) {
  return e.DB.prepare("select token,revision from integrations where rider=?")
    .bind(e.rider)
    .first<{ token: string; revision: number }>();
}
async function decrypt(e: Env, raw: string) {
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
function fileKey(rider: string, id: string, legacy = false) {
  if (legacy && rider === "original") return id;
  return "riders/" + rider + "/" + id;
}
async function recording(e: Account, id: string) {
  const row = await e.DB.prepare(
    "select legacy_files from recordings where rider=? and id=?"
  )
    .bind(e.rider, id)
    .first<{ legacy_files: number }>();
  if (!row) return null;
  return e.FILES.get(fileKey(e.rider, id, !!row.legacy_files) + ".json");
}
async function enqueue(e: Account, id: string) {
  const config = await integration(e);
  if (!config?.token) return;
  const r = await e.DB.prepare(
    "update recordings set status='Queued' where rider=? and id=? and status in ('Saved','Failed') and exists(select 1 from integrations where rider=? and revision=?)"
  )
    .bind(e.rider, id, e.rider, config.revision)
    .run();
  if (!r.meta.changes) return;
  try {
    await e.SYNC.send({ rider: e.rider, id, revision: config.revision });
  } catch (err) {
    await e.DB.prepare(
      "update recordings set status='Saved' where rider=? and id=? and status='Queued' and exists(select 1 from integrations where rider=? and revision=?)"
    )
      .bind(e.rider, id, e.rider, config.revision)
      .run();
    throw err;
  }
}
// Account is constructed only after the transport has authenticated the client.
export async function accountApi(req: Request, e: Account) {
  const path = new URL(req.url).pathname;
  if (path === "/mcp") return tools(req, e);
  if (req.method === "GET") {
    if (path === "/state")
      return json({
        ...(await read(e.DB, e.rider)),
        rides: await activities(e),
        rider: e.rider,
        connected: Boolean((await integration(e))?.token),
      });
    if (/^\/ride\/[a-zA-Z0-9-]+$/.test(path)) {
      const file = await recording(e, path.slice(6));
      return file
        ? new Response(file.body, {
            headers: {
              "Cache-Control": "private, no-store",
              "Content-Type": "application/json",
            },
          })
        : json({}, 404);
    }
  }
  if (req.method !== "POST") return json({}, 404);
  const a: any = await req.json();
  if (path === "/ftp" || path === "/plan") delete a.preview;
  if (path === "/plan" || path === "/ftp")
    return json(await edit(e.DB, e.rider, path.slice(1), a));
  if (path === "/intervals") {
    const key = z.string().trim().max(256).parse(a.key);
    if (key) {
      const res = await fetch(base, { headers: auth(key) });
      if (!res.ok)
        return json({ error: "Intervals.icu rejected the API key" }, 400);
    }
    await e.DB.prepare(
      "insert into integrations values(?,?,1) on conflict(rider) do update set token=excluded.token,revision=integrations.revision+1"
    )
      .bind(e.rider, await protect(e, key))
      .run();
    await e.DB.prepare(
      "update recordings set status='Saved' where rider=? and status='Queued'"
    )
      .bind(e.rider)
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
    const existing = await e.DB.prepare(
      "select status from recordings where rider=? and id=?"
    )
      .bind(e.rider, r.id)
      .first();
    if (!existing) {
      await e.FILES.put(fileKey(e.rider, r.id) + ".json", JSON.stringify(r));
      await e.FILES.put(fileKey(e.rider, r.id) + ".fit", encode(r));
      await e.DB.prepare(
        "insert or ignore into recordings(rider,id,summary,status,started) values(?,?,?,?,?)"
      )
        .bind(
          e.rider,
          r.id,
          JSON.stringify(summary),
          r.sim ? "Simulation" : "Saved",
          r.started
        )
        .run();
    }
    if (!r.sim && (!existing || existing.status === "Saved"))
      await enqueue(e, r.id);
    return json({ ok: true });
  }
  return json({}, 404);
}
export async function serve(req: Request, env: Env, rider: string) {
  try {
    return await accountApi(req, { ...env, rider });
  } catch (err) {
    return json(
      {
        error:
          err instanceof z.ZodError
            ? "Invalid request"
            : "Could not save. Refresh and try again.",
      },
      400
    );
  }
}

// Optional compatibility for the installed single-rider clients, restricted to their old API.
export function legacy(req: Request, e: Env) {
  const key = new URL(req.url).pathname === "/mcp" ? e.MCP : e.APP;
  return key && req.headers.get("Authorization") === "Bearer " + key
    ? serve(req, e, "original")
    : null;
}
export async function queue(batch: MessageBatch<Job | string>, env: Env) {
  for (const m of batch.messages) {
    const { id, rider, revision } =
      typeof m.body === "string"
        ? { id: m.body, rider: "original", revision: 1 }
        : m.body;
    const e = { ...env, rider };
    const row = await e.DB.prepare(
      "select * from recordings where rider=? and id=? and status='Queued'"
    )
      .bind(rider, id)
      .first<{ legacy_files: number; summary: string }>();
    if (!row) continue;
    const config = await integration(e);
    if (!config?.token || config.revision !== revision) continue;
    const finish = (status: string) =>
      e.DB.prepare(
        "update recordings set status=? where rider=? and id=? and status='Queued' and exists(select 1 from integrations where rider=? and revision=?)"
      )
        .bind(status, rider, id, rider, revision)
        .run();
    try {
      const key = await decrypt(e, config.token);
      const file = await e.FILES.get(
        fileKey(rider, id, !!row.legacy_files) + ".fit"
      );
      if (!file) throw Error();
      const body = new FormData();
      body.set("file", new Blob([await file.arrayBuffer()]), id + ".fit");
      const externalId = rider === "original" ? id : rider + "-" + id;
      const res = await fetch(
        base +
          "/activities?name=" +
          encodeURIComponent(JSON.parse(row.summary).name) +
          "&external_id=" +
          encodeURIComponent(externalId),
        { method: "POST", headers: auth(key), body }
      );
      if (!res.ok || ((await res.json()) as { error?: string })?.error)
        throw Error();
      await finish("Synced");
    } catch {
      if (m.attempts < 5) m.retry({ delaySeconds: 30 * m.attempts });
      else await finish("Failed");
    }
  }
}
