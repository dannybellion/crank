import {
  axis,
  bestEfforts,
  daysUntil,
  fitnessByDay,
  lastFive,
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

test('only steady rides above an easy spin count towards efficiency', () => {
  const ef = (rows: number[][]) =>
    pastRides(
      [{ ...recording, seconds: rows.length }],
      new Map([[recording.id, measure(rows, recording.ftp)]]),
    )[0].ef;
  expect(ef(steady(1800, 170))).toBeCloseTo(170 / 140);
  // Hard is fine when it's steady.
  expect(ef(steady(1800, 240))).toBeCloseTo(240 / 140);
  // Too easy, too short, or ridden without a heart rate strap.
  expect(ef(steady(1800, 130))).toBeNull();
  expect(ef(steady(600, 170))).toBeNull();
  expect(ef(steady(1800, 170, 0))).toBeNull();
  // Rolling roads count. Hard intervals with easy rests don't.
  const varied = (hard: number, easy: number) =>
    steady(1800, easy).map((s, i) =>
      i % 360 < 180 ? [i, hard, 90, 140, hard, 0] : s,
    );
  expect(ef(varied(250, 125))).not.toBeNull();
  expect(ef(varied(270, 120))).toBeNull();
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
  expect(values[0]).toBe(15);
  expect(values[1]).toBeCloseTo(15 + 69 / 42);
  expect(values[2]).toBeCloseTo(values[1] * (41 / 42));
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

test('the efficiency trend averages the last five steady rides', () => {
  const rides = [1.2, 1.4, null, 1.2, 1.4, 1.3, 1.7].map((ef, i) =>
    past('2026-12-0' + (i + 1), { ef }),
  );
  expect(lastFive(rides.slice(0, 5), r => r.ef).size).toBe(0);
  const trend = lastFive(rides, r => r.ef);
  expect([...trend.keys()]).toEqual(['2026-12-06', '2026-12-07']);
  expect(trend.get('2026-12-06')).toBeCloseTo(1.3);
  expect(trend.get('2026-12-07')).toBeCloseTo(1.4);
});

test('a ride keeps the figures shown when it is tapped', () => {
  const dropout = steady(1800, 170).map((s, i) =>
    i < 60 ? [i, 170, 90, 0, 170, 0] : s,
  );
  expect(measure(dropout, 250)).toMatchObject({ np: 170, hr: 140 });
  expect(measure(steady(1800, 170, 0), 250).hr).toBeNull();
});

test('efficiency always sits above fitness on their shared chart', () => {
  expect(axis([15, 18], 0.15, 0.5)).toEqual([10, 15, 20, 25, 30]);
  const share = (v: number, m: number[]) => (v - m[0]) / (m[4] - m[0]);
  for (const [low, high] of [
    [3, 18],
    [17, 28],
    [60, 71],
    [15, 140],
  ])
    expect(share(high, axis([low, high], 0.15, 0.5))).toBeLessThanOrEqual(0.5);
  for (const [low, high] of [
    [135, 135],
    [125, 155],
    [90, 210],
  ]) {
    const marks = axis([low, high], 0.52, 0.97, -Infinity);
    expect(share(low, marks)).toBeGreaterThanOrEqual(0.52);
    expect(share(high, marks)).toBeLessThanOrEqual(0.97);
  }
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
