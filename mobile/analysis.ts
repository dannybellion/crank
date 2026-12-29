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

// Effective power is what a ride says you'd hold at the usual heart rate for that
// kind of riding, so that rides of different shapes can share one line.
export const usualHR = { zone2: 135, threshold: 160, vo2: 170 };
export type Kind = keyof typeof usualHR;
export type Effective = { score: number; watts: number; hr: number };

// The shares of FTP a stretch has to average, and the shares that end it, which
// are wider so that uneven power doesn't break it into pieces. Pausing or easing
// off for up to `pause` seconds doesn't end it either. `least` is the shortest
// that counts.
const zone2Band = { from: 0.55, to: 0.75, below: 0.4, above: 0.9, pause: 120 };
const hardBand = {
  from: 0.9,
  to: Infinity,
  below: 0.75,
  above: Infinity,
  pause: 1,
};
const least = { zone2: 1200, threshold: 300, vo2: 150 };
// Heart rate is still catching up with the power for this long. It settles more
// slowly at an easy pace, often from cold.
const settling = { zone2: 300, hard: 120 };
// Hard efforts are also read at the length they're usually ridden for, using the
// critical power curve: power = CP + W' / time. Trained cyclists hold about 60
// seconds of critical power in reserve (W' / CP). Zone 2 doesn't draw on it.
const usualLength = { threshold: 1200, vo2: 180 };
const heldFor = (seconds: number) => 1 + 60 / seconds;

// Stretches where the 30-second average power is within a band.
function stretches(rows: number[][], ftp: number, band: typeof zone2Band) {
  const within = (w: number) => w >= ftp * band.from && w <= ftp * band.to;
  const found: number[][][] = [];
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
      if (i < to && within(average)) {
        if (first < 0) first = i;
        last = i;
      }
      if (
        first < 0 ||
        (i < to &&
          average <= ftp * band.above &&
          (average >= ftp * band.below || i - last <= band.pause))
      )
        continue;
      // The average blurs the ends, so find where the power itself changes.
      let start = Math.max(done, first - 15),
        end = Math.min(to, last + 16);
      while (start < end && !within(rows[start][1])) start++;
      while (end > start && !within(rows[end - 1][1])) end--;
      if (end > start) found.push(rows.slice(start, end));
      done = Math.max(done, end);
      first = -1;
    }
  };
  let from = 0;
  for (let i = 1; i <= rows.length; i++)
    if (i === rows.length || rows[i][0] - rows[i - 1][0] > band.pause) {
      collect(from, i);
      from = i;
    }
  return found;
}

// What a ride's zone 2, threshold and VO2 riding each say about the power
// available at that kind's usual heart rate. Only the time spent there counts.
export function effectivePower(rows: number[][], ftp: number) {
  const totals = {
    zone2: { seconds: 0, watts: 0, level: 0, beats: 0 },
    threshold: { seconds: 0, watts: 0, level: 0, beats: 0 },
    vo2: { seconds: 0, watts: 0, level: 0, beats: 0 },
  };
  for (const band of [zone2Band, hardBand])
    for (const stretch of stretches(rows, ftp, band)) {
      const counted = stretch.slice(
        band === zone2Band ? settling.zone2 : settling.hard,
      );
      const hr = averageHR(counted);
      if (!hr) continue;
      const watts = counted.reduce((n, r) => n + r[1], 0) / counted.length;
      if (watts < ftp * band.from || watts > ftp * band.to) continue;
      // Up to 105% of FTP is threshold and above is VO2.
      const kind =
        band === zone2Band ? 'zone2' : watts > ftp * 1.05 ? 'vo2' : 'threshold';
      if (stretch.length < least[kind]) continue;
      const total = totals[kind];
      total.seconds += counted.length;
      total.watts += watts * counted.length;
      total.level +=
        watts *
        counted.length *
        (kind === 'zone2'
          ? 1
          : heldFor(usualLength[kind]) / heldFor(stretch.length));
      total.beats += hr * counted.length;
    }
  const found: Record<Kind, Effective | null> = {
    zone2: null,
    threshold: null,
    vo2: null,
  };
  for (const kind of ['zone2', 'threshold', 'vo2'] as const) {
    const { seconds, watts, level, beats } = totals[kind];
    const usual = usualHR[kind],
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
