import { catalog, classify, matches } from '../catalog';
import { initial, Step } from '../training';

const zone = (step: Step, ftp = 200) =>
  classify({ id: 'id', name: 'Ride', steps: [step] }, ftp);
it('uses the highest target including fixed watts, ramps and boundary values', () => {
  expect(zone({ seconds: 60, free: true })).toMatchObject({
    group: 'Endurance',
    zone: 'Free ride',
  });
  expect(zone({ seconds: 60, ftp: 50 })).toMatchObject({
    group: 'Endurance',
    zone: 'Recovery',
  });
  expect(zone({ seconds: 60, ftp: 75 }).group).toBe('Endurance');
  expect(zone({ seconds: 60, ftp: 76 }).group).toBe('Tempo');
  expect(zone({ seconds: 60, ftp: 94 })).toMatchObject({
    group: 'Tempo',
    zone: 'Sweet spot',
  });
  expect(zone({ seconds: 60, ftp: 95 }).group).toBe('Threshold');
  expect(zone({ seconds: 60, ramp: [105, 50] }).group).toBe('Threshold');
  expect(zone({ seconds: 60, watts: 240 }).group).toBe('VO₂ max');
  expect(zone({ seconds: 60, watts: 240 }, 180).group).toBe('Anaerobic');
});
it('searches names and intensities within the chosen group or the full library', () => {
  const items = catalog(initial.workouts, 200);
  expect(matches(items, { query: ' vo2  5x2 ' })).toEqual([items[2]]);
  expect(matches(items, { query: 'VO₂' })).toEqual([items[2]]);
  expect(matches(items, { query: 'tempo' })).toEqual([items[1]]);
  expect(matches(items, { query: 'sweet spot', group: 'Tempo' })).toEqual([
    items[1],
  ]);
  expect(matches(items, { query: 'sweet', group: 'Threshold' })).toEqual([]);
  expect(matches(items, { query: '  ' })).toEqual(items);
});
