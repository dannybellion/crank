import { efforts, initial, intervalLabel, Step } from '../training';

const step = (minutes: number, ftp: number): Step => ({
  seconds: minutes * 60,
  ftp,
});
const count = (steps: Step[]) => efforts(steps, 200).length;
// Hard efforts of these lengths with easy riding around them.
const set = (...minutes: number[]) => [
  step(10, 55),
  ...minutes.flatMap(m => [step(m, 110), step(2, 50)]),
];

test('counts six efforts in a surged VO₂ session, not its 22 steps or its opener', () => {
  const steps = [
    ...[step(1, 50), step(1, 65), step(1, 90), step(0.5, 120), step(1.5, 40)],
    ...Array(5)
      .fill([step(1, 120), step(2, 108), step(4, 50)])
      .flat(),
    step(3, 108),
    step(1, 40),
  ];
  expect(steps).toHaveLength(22);
  const label = (index: number) => intervalLabel(steps, 270, index);
  expect(label(3)).toBe('6 intervals');
  expect(label(5)).toBe('Interval 1 / 6');
  expect(label(6)).toBe('Interval 1 / 6');
  expect(label(7)).toBe('1 / 6 done');
  expect(label(19)).toBe('5 / 6 done');
  expect(label(20)).toBe('Interval 6 / 6');
  expect(label(21)).toBe('6 / 6 done');
});

test('says nothing for endurance rides or one continuous effort', () => {
  const [steady, sweet, punch] = initial.workouts;
  expect(intervalLabel(steady.steps, 200, 1)).toBe('');
  expect(intervalLabel(set(20), 200, 1)).toBe('');
  expect(count(sweet.steps)).toBe(3);
  expect(count(punch.steps)).toBe(5);
});

test('drops openers but keeps every rung of ladders and pyramids', () => {
  expect(count(set(1, 1, 1, 20, 20))).toBe(2);
  expect(count(set(1, 2, 3, 4, 5))).toBe(5);
  expect(count(set(1, 2, 3, 2, 1))).toBe(5);
  // A finishing sprint is work, not a warm-up.
  expect(count(set(5, 5, 5, 1))).toBe(4);
  expect(count([])).toBe(0);
});

test('reads fixed watts, ramps and free riding', () => {
  expect(
    count([
      { seconds: 600, ramp: [45, 85] },
      { seconds: 300, watts: 210 },
      { seconds: 120, free: true },
      { seconds: 300, ramp: [90, 105] },
    ]),
  ).toBe(2);
});
