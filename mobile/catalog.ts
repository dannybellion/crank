import { Workout } from './training';

export const groups = [
  'Endurance',
  'Tempo',
  'Threshold',
  'VO₂ max',
  'Anaerobic',
] as const;
export type Group = (typeof groups)[number];
export type LibraryFilter = { group?: Group; query: string };

// Match the highest prescribed target on the workout poster. Fixed-watt
// workouts can change group when the rider changes FTP.
export function classify(w: Workout, ftp: number) {
  const peak = Math.max(
    ...w.steps.map(s =>
      s.ramp ? Math.max(...s.ramp) : s.ftp ?? ((s.watts ?? 0) * 100) / ftp,
    ),
  );
  const group: Group =
    peak <= 75
      ? 'Endurance'
      : peak <= 94
      ? 'Tempo'
      : peak <= 105
      ? 'Threshold'
      : peak <= 120
      ? 'VO₂ max'
      : 'Anaerobic';
  const zone =
    peak === 0
      ? 'Free ride'
      : peak < 56
      ? 'Recovery'
      : peak >= 88 && peak <= 94
      ? 'Sweet spot'
      : group;
  return { peak, group, zone };
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/₂/g, '2')
    .replace(/×/g, 'x')
    .replace(/[\s·._–-]+/g, '');

export function catalog(workouts: Workout[], ftp: number) {
  return workouts.map(w => {
    const { group, zone } = classify(w, ftp);
    return {
      w,
      group,
      seconds: w.steps.reduce((total, step) => total + step.seconds, 0),
      search: [w.name, group, zone].map(normalize),
    };
  });
}

export function matches(
  items: ReturnType<typeof catalog>,
  { group, query }: LibraryFilter,
) {
  const terms = query.trim().split(/\s+/).map(normalize);
  return items.filter(
    i =>
      (!group || group === i.group) &&
      terms.every(term => i.search.some(value => value.includes(term))),
  );
}
