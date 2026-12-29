import {
  Curve,
  durations,
  Effective,
  effectivePower,
  Kind,
  powerCurve,
  rideEfficiency,
} from './analysis';
import { add, date, Recording, rideMetrics } from './calendar';

export type PastRide = {
  id: string;
  name: string;
  day: string;
  started: number;
  seconds: number;
  load: number;
  // Only for steady rides, which can be compared with each other.
  ef: number | null;
  np?: number;
  hr?: number | null;
  curve: Curve;
  shape?: number[];
  effective?: Record<Kind, Effective | null>;
  recording: Recording;
};
export const spans = durations.filter(d => d <= 3600);

// Stop-start rides and easy spins move EF for reasons other than fitness.
function comparable({ np, avg }: Measured, { seconds, ftp }: Recording) {
  return seconds >= 1200 && np > ftp * 0.55 && np < avg * 1.15;
}

export function measure(rows: number[][], ftp: number) {
  const { np, avg, tss, watts } = rideMetrics(rows, ftp);
  const step = Math.ceil(watts.length / 36);
  const beats = rows.flatMap(s => (s[3] ? [s[3]] : []));
  return {
    load: tss,
    np: Math.round(np),
    hr: beats.length
      ? Math.round(beats.reduce((n, b) => n + b, 0) / beats.length)
      : null,
    avg,
    ef: rideEfficiency(rows),
    effective: effectivePower(rows, ftp),
    curve: powerCurve(rows).slice(0, spans.length),
    shape: watts.filter((_, i) => i % step === 0),
  };
}
export type Measured = ReturnType<typeof measure>;

// A ride still waiting to be measured is listed, but doesn't count yet.
export function pastRides(
  recordings: Recording[],
  measured: Map<string, Measured>,
): PastRide[] {
  return recordings
    .filter(r => !r.sim && r.status !== 'Simulation')
    .map(r => {
      const figures = measured.get(r.id);
      return {
        id: r.id,
        name: r.name,
        day: date(new Date(r.started)),
        started: r.started,
        seconds: r.seconds,
        recording: r,
        ...(figures ?? { load: 0, curve: [] }),
        ef: figures && comparable(figures, r) ? figures.ef : null,
      };
    })
    .sort((a, b) => a.started - b.started);
}

// A 42-day weighted average of daily training load. Nobody starts from nothing,
// so it holds a modest base until the first ride. That fades as rides build up.
const base = 15;
export function fitnessByDay(days: string[], rides: PastRide[]) {
  const loads = new Map<string, number>();
  for (const r of rides) loads.set(r.day, (loads.get(r.day) ?? 0) + r.load);
  let value = base;
  return days.map(d => {
    if (!rides.length || d < rides[0].day) return base;
    value += ((loads.get(d) ?? 0) - value) / 42;
    return value;
  });
}

export const daysUntil = (today: string, count: number) =>
  Array.from({ length: count }, (_, i) => add(today, i - count + 1));

// One ride moves with heat, sleep and coffee. The average of the last five shows
// the trend, so it starts at the fifth ride that has a value.
export function lastFive(
  rides: PastRide[],
  value: (r: PastRide) => number | null | undefined,
) {
  const values = rides.flatMap(r => {
    const v = value(r);
    return v == null ? [] : [{ id: r.id, v }];
  });
  return new Map(
    values
      .slice(4)
      .map(({ id }, i) => [
        id,
        values.slice(i, i + 5).reduce((n, q) => n + q.v, 0) / 5,
      ]),
  );
}

// Five round marks for one side of a chart. The values stay between two shares
// of its height, so two lines can use the same chart without crossing.
export function axis(values: number[], from: number, to: number, least = 0) {
  const low = Math.min(...values),
    high = Math.max(...values);
  let marks: number[] = [];
  for (const step of [5, 10, 20, 25, 50, 75, 100, 200]) {
    const first = Math.max(least, Math.floor(low / step - from * 4) * step);
    marks = [0, 1, 2, 3, 4].map(i => first + i * step);
    if (high <= first + to * 4 * step) break;
  }
  return marks;
}

export type Best = { watts: number; ride: PastRide } | null;
export function bestEfforts(rides: PastRide[], from: string, to: string) {
  const best: Best[] = spans.map(() => null);
  for (const ride of rides)
    if (ride.day >= from && ride.day <= to)
      ride.curve.forEach((watts, i) => {
        if (watts && i < best.length && watts > (best[i]?.watts ?? 0))
          best[i] = { watts, ride };
      });
  // A power held for longer was within reach for less time too. Without this,
  // interval sessions make the curve zigzag.
  for (let i = best.length - 2; i >= 0; i--)
    if ((best[i + 1]?.watts ?? 0) > (best[i]?.watts ?? 0))
      best[i] = best[i + 1];
  return best;
}
