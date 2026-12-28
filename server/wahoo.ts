import { Decoder, Stream } from "@garmin/fitsdk";
import { read } from "./plan.ts";
import type { Env } from "./index.ts";

const host = "https://api.wahooligan.com";
const year = 365 * 86400000;
// Cycling workout types, including indoor ones. The file itself has the last word.
const cycling = new Set([0, 11, 12, 13, 14, 15, 16, 49, 61, 68, 70]);
const perPage = 10;

type Account = Env & { rider: string };
type Link = {
  rider: string;
  access: string;
  refresh: string | null;
  expires: number;
  page: number | null;
  since: number;
};
type Workout = {
  id: number;
  name?: string | null;
  starts: string;
  workout_type_id: number;
  workout_summary?: { file?: { url?: string | null } | null } | null;
};

export type Imported = {
  started: number;
  elapsed: number;
  ftp?: number;
  samples: number[][];
};
// Reads a ride into Crank's one-second rows. Positions are never kept.
export function decode(file: ArrayBuffer): Imported | null {
  const decoder = new Decoder(Stream.fromArrayBuffer(file));
  if (!decoder.isFIT()) return null;
  const { messages } = decoder.read({ mergeHeartRates: false }) as unknown as {
    messages: Record<string, any[]>;
  };
  if (messages.sessionMesgs?.[0]?.sport !== "cycling") return null;
  const records = (messages.recordMesgs ?? []).filter((r) => r.timestamp);
  if (!records.length) return null;
  const started = +records[0].timestamp;
  const laps = (messages.lapMesgs ?? [])
    .map((l) => +l.startTime)
    .sort((a, b) => a - b);
  const samples: number[][] = [];
  let lap = 0;
  for (const r of records) {
    const at = +r.timestamp,
      second = Math.round((at - started) / 1000);
    const last = samples.at(-1);
    if (last && second <= last[0]) continue;
    // A missed reading or two is a dropout. Anything longer is a stop.
    if (last && second - last[0] <= 3)
      for (let s = last[0] + 1; s < second; s++)
        samples.push([s, ...last.slice(1)]);
    while (laps[lap + 1] <= at) lap++;
    samples.push([
      second,
      r.power ?? 0,
      r.cadence ?? 0,
      r.heartRate ?? 0,
      0,
      lap,
    ]);
    if (samples.length > 86400) return null;
  }
  const ftp =
    messages.sessionMesgs[0].thresholdPower ||
    messages.zonesTargetMesgs?.[0]?.functionalThresholdPower;
  return {
    started,
    elapsed: samples.at(-1)![0] + 1,
    ftp: ftp || undefined,
    samples,
  };
}

// The same ride recorded twice shares most of its time with the other copy.
export async function overlapping(
  e: Account,
  started: number,
  elapsed: number
) {
  const end = started + elapsed * 1000;
  const near = await e.DB.prepare(
    "SELECT id,summary FROM recordings WHERE rider=? AND started>? AND started<? AND status<>'Simulation'"
  )
    .bind(e.rider, started - 86400000, end)
    .all<{ id: string; summary: string }>();
  return near.results
    .filter(({ summary }) => {
      const other = JSON.parse(summary);
      const length = (other.elapsed ?? other.seconds) * 1000;
      const shared =
        Math.min(end, other.started + length) -
        Math.max(started, other.started);
      return shared > Math.min(length, elapsed * 1000) / 2;
    })
    .map((r) => r.id);
}

const idOf = (w: Workout) => "wahoo-" + w.id;
async function save(e: Account, w: Workout, url: string) {
  if (!url.startsWith("https://")) return;
  const response = await fetch(url);
  if (response.status >= 500) throw Error("Wahoo file " + response.status);
  if (!response.ok) return;
  let ride: Imported | null;
  try {
    ride = decode(await response.arrayBuffer());
  } catch {
    // An unreadable file won't improve by trying again.
    return;
  }
  if (!ride) return;
  const { started, elapsed, samples } = ride;
  const id = idOf(w);
  if ((await overlapping(e, started, elapsed)).length) return;
  const info = {
    id,
    name: (w.name || "Ride").slice(0, 120),
    started,
    ftp: ride.ftp ?? (await read(e.DB, e.rider)).plan.ftp,
    sim: false,
    source: "wahoo",
  };
  const avg = Math.round(
    samples.reduce((n, s) => n + s[1], 0) / samples.length
  );
  await e.FILES.put(
    "riders/" + e.rider + "/" + id + ".json",
    JSON.stringify({ ...info, samples })
  );
  await e.DB.prepare(
    "INSERT OR IGNORE INTO recordings(rider,id,summary,status,started) VALUES(?,?,?,?,?)"
  )
    .bind(
      e.rider,
      id,
      JSON.stringify({ ...info, avg, seconds: samples.length, elapsed }),
      "Saved",
      started
    )
    .run();
}
async function known(e: Account, w: Workout) {
  return !!(await e.DB.prepare(
    "SELECT 1 FROM recordings WHERE rider=? AND id=?"
  )
    .bind(e.rider, idOf(w))
    .first());
}

class Refused extends Error {}
async function tokens(e: Env, grant: Record<string, string>) {
  const response = await fetch(host + "/oauth/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: e.WAHOO_CLIENT_ID!,
      client_secret: e.WAHOO_CLIENT_SECRET!,
      ...grant,
    }),
  });
  if (response.status === 400 || response.status === 401) throw new Refused();
  if (!response.ok) throw Error("Wahoo sign-in " + response.status);
  const t = await response.json<{
    access_token: string;
    refresh_token: string;
    expires_in: number;
  }>();
  return {
    access: t.access_token,
    refresh: t.refresh_token,
    expires: Date.now() + t.expires_in * 1000,
  };
}
const get = (path: string, access: string, method = "GET") =>
  fetch(host + path, {
    method,
    headers: { Authorization: "Bearer " + access },
  });
const linkOf = (e: Account) =>
  e.DB.prepare("SELECT * FROM wahoo WHERE rider=?").bind(e.rider).first<Link>();
// Wahoo tokens last two hours, and replacing one only counts once it's used.
async function accessFor(e: Account, link: Link) {
  if (link.expires > Date.now() + 60000) return link.access;
  const t = await tokens(e, {
    grant_type: "refresh_token",
    refresh_token: link.refresh!,
  });
  await e.DB.prepare(
    "UPDATE wahoo SET access=?,refresh=?,expires=? WHERE rider=?"
  )
    .bind(t.access, t.refresh, t.expires, e.rider)
    .run();
  return t.access;
}

const redirect = (e: Env) => e.PUBLIC_ORIGIN + "/wahoo/callback";
export async function status(e: Account) {
  if (!e.WAHOO_CLIENT_ID) return undefined;
  const link = await linkOf(e);
  return !link
    ? "off"
    : !link.refresh
    ? "expired"
    : link.page
    ? "importing"
    : "on";
}
export async function connect(e: Account) {
  if (!e.WAHOO_CLIENT_ID) throw Error("Wahoo isn't set up");
  const state = crypto.randomUUID();
  await e.DB.prepare("DELETE FROM wahoo_links WHERE rider=? OR expires<?")
    .bind(e.rider, Date.now())
    .run();
  await e.DB.prepare("INSERT INTO wahoo_links VALUES(?,?,?)")
    .bind(state, e.rider, Date.now() + 600000)
    .run();
  const url = new URL(host + "/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: e.WAHOO_CLIENT_ID,
    redirect_uri: redirect(e),
    response_type: "code",
    scope: "user_read workouts_read offline_data",
    state,
  }).toString();
  return { url: url.href };
}
// Returns the rider once Wahoo has confirmed. Each link works once.
export async function finish(url: URL, e: Env) {
  const code = url.searchParams.get("code"),
    state = url.searchParams.get("state");
  if (!e.WAHOO_CLIENT_ID || !state) return null;
  const rider = await e.DB.prepare(
    "DELETE FROM wahoo_links WHERE state=? AND expires>? RETURNING rider"
  )
    .bind(state, Date.now())
    .first<string>("rider");
  if (!rider || !code) return null;
  const t = await tokens(e, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirect(e),
  });
  const me = await get("/v1/user", t.access);
  if (!me.ok) throw Error("Wahoo user " + me.status);
  const { id } = await me.json<{ id: number }>();
  await e.DB.prepare("DELETE FROM wahoo WHERE user=? OR rider=?")
    .bind(id, rider)
    .run();
  await e.DB.prepare(
    "INSERT INTO wahoo(rider,user,access,refresh,expires,page,since,checked) VALUES(?,?,?,?,?,1,?,?)"
  )
    .bind(
      rider,
      id,
      t.access,
      t.refresh,
      t.expires,
      Date.now() - year,
      Date.now()
    )
    .run();
  return rider;
}
export async function disconnect(e: Account) {
  const link = await linkOf(e);
  if (link?.refresh)
    await accessFor(e, link)
      .then((access) => get("/v1/permissions", access, "DELETE"))
      .catch(() => {});
  await e.DB.prepare("DELETE FROM wahoo WHERE rider=?").bind(e.rider).run();
}

// Fetches one page of workouts, newest first. The timer calls it again until it
// reaches `since`, which keeps within Wahoo's limit of 25 requests in 5 minutes.
export async function sync(e: Account) {
  const link = await linkOf(e);
  if (!link?.refresh) return;
  const page = link.page ?? 1;
  try {
    const access = await accessFor(e, link);
    const ask = async <A>(path: string) => {
      const response = await get(path, access);
      if (response.status === 401) throw new Refused();
      if (!response.ok) throw Error("Wahoo " + response.status);
      return response.json<A>();
    };
    const { workouts } = await ask<{ workouts: Workout[] }>(
      `/v1/workouts?page=${page}&per_page=${perPage}`
    );
    let done = workouts.length < perPage;
    for (const w of workouts) {
      const starts = Date.parse(w.starts);
      if (starts < link.since) {
        done = true;
        break;
      }
      if (
        starts > Date.now() ||
        !cycling.has(w.workout_type_id) ||
        (await known(e, w))
      )
        continue;
      // Wahoo leaves the file out of the list.
      const url = (
        w.workout_summary ??
        (await ask<Workout>("/v1/workouts/" + w.id)).workout_summary
      )?.file?.url;
      if (url) await save(e, w, url);
    }
    await e.DB.prepare(
      done
        ? "UPDATE wahoo SET page=NULL,since=?,checked=? WHERE rider=?"
        : "UPDATE wahoo SET page=?,checked=? WHERE rider=?"
    )
      .bind(
        ...(done ? [Date.now() - 14 * 86400000] : [page + 1]),
        Date.now(),
        e.rider
      )
      .run();
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    await e.DB.prepare("UPDATE wahoo SET refresh=NULL WHERE rider=?")
      .bind(e.rider)
      .run();
  }
}
// New rides arrive by themselves. A weekly look catches any that didn't, and
// keeps the sign-in alive, which Wahoo drops after 60 days without use.
export async function syncAll(e: Env) {
  const due = await e.DB.prepare(
    "SELECT rider FROM wahoo WHERE refresh IS NOT NULL AND (page IS NOT NULL OR checked<?)"
  )
    .bind(Date.now() - 7 * 86400000)
    .all<{ rider: string }>();
  for (const { rider } of due.results)
    await sync({ ...e, rider }).catch((error) => console.error(String(error)));
}

const digest = async (s: string) =>
  new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))
  ).join();
// Wahoo tries again later unless the answer is 200.
export async function webhook(req: Request, e: Env) {
  const body = await req.json<any>().catch(() => null);
  if (
    !e.WAHOO_WEBHOOK_TOKEN ||
    (await digest(String(body?.webhook_token))) !==
      (await digest(e.WAHOO_WEBHOOK_TOKEN))
  )
    return 401;
  const summary = body.workout_summary,
    w: Workout | undefined = summary?.workout,
    url = summary?.file?.url;
  if (!w || !url || !cycling.has(w.workout_type_id)) return 200;
  const rider = await e.DB.prepare("SELECT rider FROM wahoo WHERE user=?")
    .bind(body.user?.id ?? 0)
    .first<string>("rider");
  if (!rider) return 200;
  const account = { ...e, rider };
  if (!(await known(account, w))) await save(account, w, url);
  return 200;
}
