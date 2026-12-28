import { Curve, durations, efficiencyFactor, powerCurve } from './analysis';
import { add, date, Recording, rideMetrics } from './calendar';

export type PastRide = {
  id: string;
  name: string;
  day: string;
  started: number;
  seconds: number;
  load: number;
  // Only for steady endurance rides, which can be compared with each other.
  ef: number | null;
  curve: Curve;
  shape?: number[];
  recording: Recording;
};
export const spans = durations.filter(d => d <= 3600);

// Intervals and races raise or lower EF for reasons other than fitness.
function endurance(
  ef: number | null,
  {
    seconds,
    np,
    avg,
    ftp,
  }: { seconds: number; np?: number; avg?: number; ftp?: number },
) {
  return ef && np && avg && ftp && seconds >= 1200
    ? np <= ftp * 0.8 && np <= avg * 1.2
      ? ef
      : null
    : null;
}

export function measure(rows: number[][], ftp: number) {
  const { np, avg, tss, watts } = rideMetrics(rows, ftp);
  const step = Math.ceil(watts.length / 36);
  return {
    load: tss,
    ef: endurance(efficiencyFactor(rows), {
      seconds: rows.length,
      np,
      avg,
      ftp,
    }),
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
    .map(r => ({
      id: r.id,
      name: r.name,
      day: date(new Date(r.started)),
      started: r.started,
      seconds: r.seconds,
      recording: r,
      ...(measured.get(r.id) ?? { load: 0, ef: null, curve: [] }),
    }))
    .sort((a, b) => a.started - b.started);
}

// A 42-day weighted average of daily training load, starting from nothing.
export function fitnessByDay(days: string[], rides: PastRide[]) {
  const loads = new Map<string, number>();
  for (const r of rides) loads.set(r.day, (loads.get(r.day) ?? 0) + r.load);
  let value = 0;
  return days.map(d => {
    value += ((loads.get(d) ?? 0) - value) / 42;
    return value;
  });
}

export const daysUntil = (today: string, count: number) =>
  Array.from({ length: count }, (_, i) => add(today, i - count + 1));

// One ride's EF moves with heat, sleep and coffee. Average it with its
// neighbours to show the trend.
export function efficiencyTrend(rides: PastRide[]) {
  const points = rides.flatMap(r =>
    r.ef == null ? [] : [{ day: r.day, ef: r.ef }],
  );
  return points.map((p, i) => {
    const near = points.slice(Math.max(0, i - 3), i + 4);
    return { ...p, trend: near.reduce((n, q) => n + q.ef, 0) / near.length };
  });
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
