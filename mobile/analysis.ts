import { rideMetrics } from './calendar';
import type { Recording } from './calendar';

// Samples are per active second. Don't count time with no strap as zero bpm.
export function rideSignals(rows: number[][]) {
  let beats = 0,
    count = 0,
    sum = 0,
    peak = 0,
    energy = 0,
    start = 0;
  const efficiency: number[] = [];
  let activeWatts = 0;
  for (let i = 0; i < rows.length; i++) {
    const [, power, , hr] = rows[i];
    energy += power;
    if (!hr || (i && rows[i][0] - rows[i - 1][0] > 1)) {
      start = i;
      activeWatts = beats = 0;
    }
    if (!hr) {
      start = i + 1;
      efficiency.push(NaN);
      continue;
    }
    count++;
    sum += hr;
    peak = Math.max(peak, hr);
    activeWatts += power;
    beats += hr;
    if (i - start >= 30) {
      activeWatts -= rows[i - 30][1];
      beats -= rows[i - 30][3];
    }
    efficiency.push(activeWatts / beats);
  }
  return {
    efficiency,
    meanHR: count ? Math.round(sum / count) : 0,
    peak,
    work: Math.round(energy / 1000),
  };
}

// Efficiency Factor. Normalised power divided by average heart rate.
// A strap that dropped out for much of the ride would make the two incomparable.
export function efficiencyFactor(rows: number[][]) {
  let beats = 0,
    count = 0;
  for (const [, , , hr] of rows)
    if (hr) {
      beats += hr;
      count++;
    }
  if (!count || count < rows.length * 0.8) return null;
  return rideMetrics(rows, 1).np / (beats / count);
}

// Aerobic decoupling (Pw:HR). The percentage of Efficiency Factor lost in the
// second half. Negative when the second half was the more efficient one.
export function decoupling(rows: number[][]) {
  const half = Math.floor(rows.length / 2);
  const first = efficiencyFactor(rows.slice(0, half)),
    second = efficiencyFactor(rows.slice(half));
  return first && second != null ? (1 - second / first) * 100 : null;
}

export const durations = [
  1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 420, 600, 720,
  900, 1200, 1500, 1800, 2400, 2700, 3000, 3600, 4500, 5400, 7200, 9000, 10800,
  14400, 18000, 21600, 28800, 36000, 43200,
];
export type Curve = (number | null)[];
export function powerCurve(rows: number[][]): Curve {
  const totals = [0],
    span: number[] = [];
  let run = 0;
  rows.forEach(([t, w], i) => {
    if (i && t - rows[i - 1][0] > 1) run = 0;
    span.push(++run);
    totals.push(totals[i] + w);
  });
  return durations.map(d => {
    let best = -1;
    for (let i = d; i <= rows.length; i++) {
      if (span[i - 1] >= d) best = Math.max(best, totals[i] - totals[i - d]);
    }
    return best < 0 ? null : Math.round(best / d);
  });
}
export function previousRides(
  rides: Recording[],
  ride: Pick<Recording, 'id' | 'started'>,
) {
  return rides.filter(
    r =>
      !r.sim &&
      r.status !== 'Simulation' &&
      r.id !== ride.id &&
      r.started < ride.started &&
      r.started >= ride.started - 90 * 86400000,
  );
}
export function bestCurve(curves: Curve[]): Curve {
  return durations.map((_, i) =>
    curves.reduce<number | null>(
      (best, c) => (c[i] == null ? best : Math.max(best ?? 0, c[i])),
      null,
    ),
  );
}
