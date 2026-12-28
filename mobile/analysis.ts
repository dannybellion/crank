import { rideMetrics } from './calendar';
import type { Recording } from './calendar';

// Heart rate rises in a straight line with power, but from about 60 bpm rather
// than from zero. Counting only the beats above that gives the same number for
// an easy and a hard ride at the same fitness. 60 came from comparing over 200
// rides done within a fortnight of each other. The result is scaled to equal
// plain power / heart rate at 140 bpm.
const resting = 60,
  typical = 140;
function efficiencyAt(watts: number, hr: number) {
  // Barely above resting, the division says nothing useful.
  return hr < resting + 30
    ? null
    : (watts / (hr - resting)) * ((typical - resting) / typical);
}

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
    const seconds = Math.min(30, i - start + 1);
    efficiency.push(
      efficiencyAt(activeWatts / seconds, beats / seconds) ?? NaN,
    );
  }
  return {
    efficiency,
    meanHR: count ? Math.round(sum / count) : 0,
    peak,
    work: Math.round(energy / 1000),
  };
}

// A strap that dropped out for much of the ride would make rides incomparable.
function averageHR(rows: number[][]) {
  const beats = rows.flatMap(r => (r[3] ? [r[3]] : []));
  return beats.length && beats.length >= rows.length * 0.8
    ? beats.reduce((n, b) => n + b, 0) / beats.length
    : null;
}

// Normalised power divided by average heart rate (Efficiency Factor), adjusted
// so that riding harder doesn't raise it. See efficiencyAt.
export function rideEfficiency(rows: number[][]) {
  const hr = averageHR(rows);
  return hr && efficiencyAt(rideMetrics(rows, 1).np, hr);
}

// Aerobic decoupling (Pw:HR). The percentage of power per heartbeat lost in the
// second half. Negative when the second half was the more efficient one.
export function decoupling(rows: number[][]) {
  const half = Math.floor(rows.length / 2);
  const [first, second] = [rows.slice(0, half), rows.slice(half)].map(part => {
    const hr = averageHR(part);
    return hr && rideMetrics(part, 1).np / hr;
  });
  return first && second != null ? (1 - second / first) * 100 : null;
}

export const durations = [
  15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 420, 600, 720, 900, 1200, 1500,
  1800, 2400, 2700, 3000, 3600, 4500, 5400, 7200, 9000, 10800, 14400, 18000,
  21600, 28800, 36000, 43200,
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

// Hard efforts are read at the heart rate and length each kind is usually
// ridden at, so that sessions of different shapes can share one line.
export const hardKinds = {
  threshold: { hr: 160, seconds: 1200, least: 300 },
  vo2: { hr: 170, seconds: 180, least: 150 },
};
export type HardKind = keyof typeof hardKinds;
export type Hard = { score: number; watts: number; hr: number };

// Heart rate is still catching up with the power for this long.
const settling = 120;
// The critical power curve: power = CP + W' / time. Trained cyclists hold about
// 60 seconds of critical power in reserve (W' / CP).
const heldFor = (seconds: number) => 1 + 60 / seconds;

// Stretches where the 30-second average reaches 90% of FTP. One only ends when
// that drops below 75%, so uneven power doesn't break an effort into pieces.
function hardEfforts(rows: number[][], ftp: number) {
  const hard = ftp * 0.9;
  const efforts: number[][][] = [];
  const collect = (from: number, to: number) => {
    let sum = 0,
      first = -1,
      last = -1,
      done = from;
    for (let i = from - 15; i <= to; i++) {
      if (i + 15 < to) sum += rows[i + 15][1];
      if (i - 15 >= from) sum -= rows[i - 15][1];
      if (i < from) continue;
      // The window is shorter at either end of the recording.
      const average =
        sum / (Math.min(to, i + 16) - Math.max(from, i - 14) || 1);
      if (i < to && average >= hard) {
        if (first < 0) first = i;
        last = i;
      }
      if (first < 0 || (i < to && average >= ftp * 0.75)) continue;
      // The average blurs the ends, so find where the power itself changes.
      let start = Math.max(done, first - 15),
        end = Math.min(to, last + 16);
      while (start < end && rows[start][1] < hard) start++;
      while (end > start && rows[end - 1][1] < hard) end--;
      if (end > start) efforts.push(rows.slice(start, end));
      done = Math.max(done, end);
      first = -1;
    }
  };
  let from = 0;
  for (let i = 1; i <= rows.length; i++)
    if (i === rows.length || rows[i][0] - rows[i - 1][0] > 1) {
      collect(from, i);
      from = i;
    }
  return efforts;
}

// What a ride's threshold and VO2 efforts say about the power available at that
// kind's usual heart rate. Up to 105% of FTP is threshold and above is VO2.
export function hardPower(rows: number[][], ftp: number) {
  const found: Record<HardKind, Hard | null> = { threshold: null, vo2: null };
  const totals = {
    threshold: { seconds: 0, watts: 0, level: 0, beats: 0 },
    vo2: { seconds: 0, watts: 0, level: 0, beats: 0 },
  };
  for (const effort of hardEfforts(rows, ftp)) {
    const counted = effort.slice(settling);
    const hr = averageHR(counted);
    if (!hr) continue;
    const watts = counted.reduce((n, r) => n + r[1], 0) / counted.length;
    if (watts < ftp * 0.9) continue;
    const kind = watts > ftp * 1.05 ? 'vo2' : 'threshold';
    if (effort.length < hardKinds[kind].least) continue;
    const total = totals[kind];
    total.seconds += counted.length;
    total.watts += watts * counted.length;
    total.level +=
      (watts * counted.length * heldFor(hardKinds[kind].seconds)) /
      heldFor(effort.length);
    total.beats += hr * counted.length;
  }
  for (const kind of ['threshold', 'vo2'] as const) {
    const { seconds, watts, level, beats } = totals[kind];
    const usual = hardKinds[kind].hr,
      hr = beats / seconds;
    // Too far from the usual heart rate, the adjustment would be a guess.
    if (!seconds || Math.abs(hr - usual) > 15) continue;
    found[kind] = {
      score: ((level / seconds) * (usual - resting)) / (hr - resting),
      watts: Math.round(watts / seconds),
      hr: Math.round(hr),
    };
  }
  return found;
}
