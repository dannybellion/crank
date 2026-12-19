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
