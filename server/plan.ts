import { z } from "zod";
import { initial, stats, type Plan, type Step } from "../mobile/training.ts";
const date = z.string().date();
const id = z.string().regex(/^[a-zA-Z0-9-]{1,64}$/);
const pct = z.number().min(1).max(300);
const step = z
  .object({
    seconds: z.number().int().min(1).max(21600),
    ftp: pct.optional(),
    watts: z.number().int().min(1).max(1500).optional(),
    ramp: z.tuple([pct, pct]).optional(),
    free: z.literal(true).optional(),
    cadence: z.tuple([z.number(), z.number()]).optional(),
    message: z.string().max(250).optional(),
  })
  .strict()
  .refine(
    (s) => [s.ftp, s.watts, s.ramp, s.free].filter(Boolean).length === 1,
    "Choose exactly one of ftp, watts, ramp or free"
  );
const group = (s: z.ZodTypeAny) =>
  z.object({
    repeat: z.number().int().min(1).max(50),
    steps: z.array(s).min(1).max(100),
  });
const steps = z
  .array(z.union([step, group(z.union([step, group(step)]))]))
  .min(1)
  .max(300);
export const save = {
  id: id
    .optional()
    .describe("Existing workout to replace. Omit for a new workout."),
  name: z.string().trim().min(1).max(120),
  steps: steps.describe(
    "One target per step. ftp and ramp endpoints are percentages of FTP. Use repeat groups for sets."
  ),
  date: date.optional(),
  preview: z.boolean().optional(),
  version: z.number().int().optional(),
};
export const changes = {
  changes: z
    .array(
      z.discriminatedUnion("action", [
        z.object({ action: z.literal("schedule"), workout: id, date }),
        z.object({ action: z.literal("move"), session: id, date }),
        z.object({ action: z.literal("replace"), session: id, workout: id }),
        z.object({ action: z.literal("remove"), session: id }),
      ])
    )
    .min(1)
    .max(100),
  preview: z.boolean().optional(),
  version: z.number().int().optional(),
};
export const range = {
  from: date.optional(),
  to: date.optional(),
  activity: id
    .optional()
    .describe("Return interval breakdown for this activity"),
};
export const search = {
  query: z.string().optional(),
  id: id.optional().describe("Include full steps for this workout"),
};
export function expand(input: any[]) {
  const out: Step[] = [];
  let duration = 0;
  function add(items: any[]) {
    for (const s of items) {
      if (s.repeat) {
        for (let i = 0; i < s.repeat; i++) add(s.steps);
        continue;
      }
      duration += s.seconds;
      if (duration > 43200 || out.length >= 500)
        throw Error("Limit is 12 hours or 500 steps");
      out.push(s);
    }
  }
  add(input);
  return out;
}
export async function read(db: D1Database, rider: string) {
  const r = await db
    .prepare("select * from plans where rider=?")
    .bind(rider)
    .first<{ version: number; data: string }>();
  return {
    version: r?.version ?? 0,
    plan: r ? (JSON.parse(r.data) as Plan) : structuredClone(initial),
  };
}
export async function edit(
  db: D1Database,
  rider: string,
  kind: string,
  input: any
) {
  const { version, plan } = await read(db, rider);
  if (input.version != null && input.version !== version)
    throw Error("Calendar changed. Refresh and retry.");
  const lookup = (id: string) => {
    const w = plan.workouts.find((x) => x.id === id);
    if (!w) throw Error("Unknown workout " + id);
    return w;
  };
  const schedule = (date: string, id: string) => {
    const s = { id: crypto.randomUUID(), date, workout: lookup(id) };
    plan.sessions.push(s);
    return s.id;
  };
  let result: any;
  if (kind === "ftp")
    plan.ftp = z.number().int().min(50).max(600).parse(input.ftp);
  else if (kind === "save") {
    const a = z.object(save).parse(input);
    const w = {
      id: a.id ?? crypto.randomUUID(),
      name: a.name,
      steps: expand(a.steps),
    };
    if (a.id) plan.workouts[plan.workouts.indexOf(lookup(a.id))] = w;
    else plan.workouts.push(w);
    result = {
      id: w.id,
      ...stats(w, plan.ftp),
      session: a.date ? schedule(a.date, w.id) : undefined,
    };
  } else
    result = z
      .object(changes)
      .parse(input)
      .changes.map((c) => {
        if (c.action === "schedule") return schedule(c.date, c.workout);
        const s = plan.sessions.find((x) => x.id === c.session);
        if (!s) throw Error("Unknown session");
        if (c.action === "remove")
          plan.sessions.splice(plan.sessions.indexOf(s), 1);
        if (c.action === "move") s.date = c.date;
        if (c.action === "replace") s.workout = lookup(c.workout);
        return s.id;
      });
  if (input.preview) return { version, preview: true, result };
  const json = JSON.stringify(plan);
  if (json.length > 1500000) throw Error("Plan full");
  const r = await db
    .prepare(
      "insert into plans values(?,?,?) on conflict(rider) do update set data=excluded.data,version=excluded.version where plans.version=?"
    )
    .bind(rider, version + 1, json, version)
    .run();
  if (!r.meta.changes) throw Error("Concurrent edit. Refresh first.");
  return { version: version + 1, result };
}
