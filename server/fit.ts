import { Encoder, Profile } from "@garmin/fitsdk";
import { z } from "zod";
export const ride = z.object({
  id: z.string().regex(/^[a-zA-Z0-9-]{6,64}$/),
  name: z.string().max(120),
  started: z.number().int().positive(),
  ftp: z.number().positive(),
  session: z.string().optional(),
  sim: z.boolean(),
  samples: z
    .array(
      z.tuple([
        z.number(),
        z.number(),
        z.number(),
        z.number(),
        z.number(),
        z.number(),
      ])
    )
    .min(1)
    .max(86400),
});
export type Ride = z.infer<typeof ride>;
export function encode(r: Ride) {
  const e = new Encoder(),
    write = e.onMesg.bind(e) as (
      num: number,
      fields: Record<string, unknown>
    ) => void,
    m = Profile.MesgNum;
  const startTime = new Date(r.started),
    sport = "cycling",
    subSport = "indoorCycling";
  write(m.FILE_ID, {
    manufacturer: "development",
    product: 1,
    timeCreated: startTime,
    type: "activity",
  });
  const time = (i: number) => new Date(r.started + r.samples[i][0] * 1000);
  const event = (timestamp: Date, eventType: string) =>
    write(m.EVENT, { timestamp, event: "timer", eventType });
  let laps = 0,
    first = 0;
  const totals = (a: number, b: number) => {
    const rows = r.samples.slice(a, b + 1);
    const avg = (c: number) =>
      Math.round(rows.reduce((n, s) => n + s[c], 0) / rows.length);
    return {
      startTime: time(a),
      timestamp: new Date(+time(b) + 1000),
      totalTimerTime: rows.length,
      totalElapsedTime: 1 + (+time(b) - +time(a)) / 1000,
      avgPower: avg(1),
      avgCadence: avg(2),
      sport,
      subSport,
    };
  };
  r.samples.forEach(([sec, power, cadence, hr, , lap], i) => {
    if (i === 0 || sec > r.samples[i - 1][0] + 1) {
      if (i) event(new Date(+time(i - 1) + 1000), "stopAll");
      event(time(i), "start");
    }
    write(m.RECORD, {
      timestamp: time(i),
      power,
      cadence,
      ...(hr ? { heartRate: hr } : {}),
    });
    if (lap !== r.samples[i + 1]?.[5]) {
      write(m.LAP, {
        ...totals(first, i),
        messageIndex: laps++,
        event: "lap",
        eventType: "stop",
      });
      first = i + 1;
    }
  });
  const all = totals(0, r.samples.length - 1);
  event(all.timestamp, "stopAll");
  write(m.SESSION, {
    ...all,
    numLaps: laps,
    firstLapIndex: 0,
    messageIndex: 0,
    event: "session",
    eventType: "stop",
  });
  write(m.ACTIVITY, {
    timestamp: all.timestamp,
    totalTimerTime: r.samples.length,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  });
  return e.close();
}
