import { initial, stats, target } from '../training';
test('starter workouts have usable durations, intensity and power', () => {
  expect(initial.workouts).toHaveLength(3);
  for (const w of initial.workouts) {
    expect(stats(w, 260).seconds).toBeGreaterThanOrEqual(1800);
    expect(stats(w, 260).tss).toBeGreaterThan(0);
  }
  expect(target({ ramp: [40, 60], seconds: 61 }, 260, 30)).toBe(130);
  expect(target({ free: true, seconds: 10 }, 260, 0)).toBe(0);
});
