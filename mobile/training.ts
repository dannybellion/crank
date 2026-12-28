export type Step = {
  seconds: number;
  ftp?: number;
  watts?: number;
  ramp?: number[];
  free?: boolean;
  cadence?: number[];
  message?: string;
};
export type Workout = { id: string; name: string; steps: Step[] };
export type Session = { id: string; date: string; workout: Workout };
export type Plan = { ftp: number; workouts: Workout[]; sessions: Session[] };
const warm = {
  seconds: 480,
  ramp: [45, 75],
  message: 'Spin easily and let your cadence rise.',
};
const cool = {
  seconds: 240,
  ramp: [65, 40],
  message: 'Ease off and relax your shoulders.',
};
const recovery = { seconds: 180, ftp: 50 };
export const initial: Plan = {
  ftp: 200,
  sessions: [],
  workouts: [
    {
      id: 'steady',
      name: 'Steady miles',
      steps: [warm, { seconds: 1080, ftp: 68, cadence: [85, 95] }, cool],
    },
    {
      id: 'sweet',
      name: 'Sweet spot · 3 × 8',
      steps: [
        warm,
        ...Array(3)
          .fill([
            {
              seconds: 480,
              ftp: 90,
              cadence: [85, 95],
              message: 'Steady pressure through the pedals.',
            },
            recovery,
          ])
          .flat()
          .slice(0, -1),
        cool,
      ],
    },
    {
      id: 'punch',
      name: 'VO₂ max · 5 × 2',
      steps: [
        warm,
        ...Array(5)
          .fill([
            { seconds: 120, ftp: 115, message: 'Stay seated and spin fast.' },
            { seconds: 120, ftp: 50 },
          ])
          .flat()
          .slice(0, -1),
        cool,
      ],
    },
  ],
};
export function target(s: Step, f: number, t: number) {
  if (s.free) return 0;
  const p = s.ramp
    ? s.ramp[0] +
      (s.ramp[1] - s.ramp[0]) * Math.min(1, t / Math.max(1, s.seconds - 1))
    : s.ftp!;
  return Math.round(s.watts ?? (p * f) / 100);
}
export function stats(w: Workout, f: number) {
  let seconds = 0,
    p4 = 0,
    total = 0;
  const rolling: number[] = [];
  for (const s of w.steps)
    for (let t = 0; t < s.seconds; t++) {
      const x = target(s, f, t);
      seconds++;
      rolling.push(x);
      total += x;
      if (rolling.length > 30) total -= rolling.shift()!;
      p4 += (total / rolling.length) ** 4;
    }
  const intensity = (p4 / seconds) ** 0.25 / f;
  return {
    seconds,
    intensity: +intensity.toFixed(2),
    tss: Math.round((seconds * intensity ** 2) / 36),
  };
}

// The efforts a rider would count, as [first step, last step]. Neighbouring steps
// at tempo or above are one effort, so a surge into a VO₂ block isn't two.
export function efforts(steps: Step[], ftp: number) {
  const all: { first: number; last: number; seconds: number }[] = [];
  let resting = true;
  steps.forEach((s, i) => {
    const low = Math.min(target(s, ftp, 0), target(s, ftp, s.seconds));
    if (low < ftp * 0.76) {
      resting = true;
      return;
    }
    if (resting) all.push({ first: i, last: i, seconds: 0 });
    const effort = all[all.length - 1];
    effort.last = i;
    effort.seconds += s.seconds;
    resting = false;
  });
  // Leave out warm-up openers. They come before a main set of matching efforts
  // that makes up most of the work, and last no more than half as long. Ladders
  // and pyramids have no such set, so every rung counts.
  const work = all.reduce((n, e) => n + e.seconds, 0);
  let half = 0;
  const typical = [...all]
    .sort((a, b) => a.seconds - b.seconds)
    .find(e => (half += e.seconds) >= work / 2)?.seconds;
  if (typical) {
    const matches = (e: (typeof all)[number]) =>
      Math.abs(e.seconds - typical) <= typical * 0.1;
    const main = all.filter(matches).reduce((n, e) => n + e.seconds, 0);
    if (main >= work / 2)
      while (all[0].seconds <= typical / 2 && !matches(all[0])) all.shift();
  }
  return all.map(({ first, last }) => [first, last]);
}

// One continuous effort, or a steady endurance ride, has nothing to count.
export function intervalLabel(steps: Step[], ftp: number, index: number) {
  const list = efforts(steps, ftp);
  const n = list.length;
  if (n < 2) return '';
  const i = list.findIndex(([, last]) => index <= last);
  if (i < 0) return `${n} / ${n} done`;
  if (index >= list[i][0]) return `Interval ${i + 1} / ${n}`;
  return i ? `${i} / ${n} done` : `${n} intervals`;
}
