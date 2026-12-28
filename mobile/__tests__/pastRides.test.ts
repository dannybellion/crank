import {
  bestEfforts,
  daysUntil,
  efficiencyTrend,
  fitnessByDay,
  measure,
  PastRide,
  pastRides,
  spans,
} from '../pastRides';

const steady = (seconds: number, watts: number, hr = 140) =>
  Array.from({ length: seconds }, (_, i) => [i, watts, 90, hr, watts, 0]);
const recording = {
  id: 'ride-123',
  name: 'Zone 2',
  started: new Date(2026, 11, 20, 9).getTime(),
  seconds: 1800,
  ftp: 250,
  status: 'Synced',
};
const past = (day: string, over: Partial<PastRide> = {}): PastRide => ({
  id: day,
  name: day,
  day,
  started: 0,
  seconds: 3600,
  load: 0,
  ef: null,
  curve: [],
  recording,
  ...over,
});

test('only steady endurance rides count towards efficiency', () => {
  expect(measure(steady(1800, 170), 250).ef).toBeCloseTo(170 / 140);
  // Too hard, too short, or ridden without a heart rate strap.
  expect(measure(steady(1800, 240), 250).ef).toBeNull();
  expect(measure(steady(600, 170), 250).ef).toBeNull();
  expect(measure(steady(1800, 170, 0), 250).ef).toBeNull();
  // Sprints with long rests average out as easy but aren't steady.
  const sprints = steady(1800, 60).map((s, i) =>
    i % 300 < 30 ? [i, 500, 90, 140, 500, 0] : s,
  );
  expect(measure(sprints, 250).ef).toBeNull();
});

test('rides are listed before they are measured, without simulations', () => {
  const earlier = {
    ...recording,
    id: 'ride-1',
    started: recording.started - 1,
  };
  const all = [recording, earlier, { ...recording, id: 'sim', sim: true }];
  expect(pastRides(all, new Map()).map(r => [r.id, r.load])).toEqual([
    ['ride-1', 0],
    ['ride-123', 0],
  ]);
  const figures = measure(steady(1800, 170), 250);
  const [, ride] = pastRides(all, new Map([['ride-123', figures]]));
  expect(ride).toMatchObject({ day: '2026-12-20', load: figures.load });
  expect(ride.curve).toHaveLength(spans.length);
});

test('fitness builds with load and fades with rest', () => {
  const days = daysUntil('2026-12-28', 3);
  expect(days[0]).toBe('2026-12-26');
  const values = fitnessByDay(days, [past('2026-12-27', { load: 84 })]);
  expect(values.slice(0, 2)).toEqual([0, 2]);
  expect(values[2]).toBeCloseTo(2 - 2 / 42);
});

test('best efforts keep the ride that set them and respect the dates', () => {
  const a = past('2026-12-01', { curve: [500, 400, null] }),
    b = past('2026-12-10', { curve: [450, 420, 300] }),
    old = past('2026-10-01', { curve: [900, 900, 900] });
  const best = bestEfforts([old, a, b], '2026-12-01', '2026-12-10');
  expect(best).toHaveLength(spans.length);
  expect(best.slice(0, 4).map(e => e && [e.watts, e.ride.day])).toEqual([
    [500, '2026-12-01'],
    [420, '2026-12-10'],
    [300, '2026-12-10'],
    null,
  ]);
});

test('the efficiency trend smooths neighbouring rides', () => {
  const trend = efficiencyTrend([
    past('2026-12-01', { ef: 1.2 }),
    past('2026-12-02'),
    past('2026-12-03', { ef: 1.4 }),
  ]);
  expect(trend.map(p => p.day)).toEqual(['2026-12-01', '2026-12-03']);
  expect(trend[0].trend).toBeCloseTo(1.3);
});

test('the power curve never rises with duration', () => {
  const best = bestEfforts(
    [past('2026-12-01', { curve: [400, 250, 280, 200] })],
    '2026-12-01',
    '2026-12-01',
  );
  expect(best.slice(0, 5).map(e => e?.watts)).toEqual([
    400,
    280,
    280,
    200,
    undefined,
  ]);
});
