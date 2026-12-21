import {
  powerCurve,
  bestCurve,
  previousRides,
  rideSignals,
  durations,
} from '../analysis';
import { rideMetrics } from '../calendar';

it('compares rolling average watts at matching durations without spanning a pause', () => {
  const rows = [80, 230, 220, 180, 260, 270].map((w, i) => [
    i + (i >= 4 ? 15 : 0),
    w,
  ]);
  const curve = powerCurve(rows);
  expect(curve.slice(0, 4)).toEqual([270, 265, 210, null]);
  const sustained = powerCurve(Array.from({ length: 5 }, (_, i) => [i, 222]));
  expect(bestCurve([curve, sustained]).slice(0, 5)).toEqual([
    270,
    265,
    222,
    222,
    null,
  ]);
  expect(powerCurve([[1, 0]]).slice(0, 2)).toEqual([0, null]);
});
it('matches brute-force bests including efforts at both ends of the recording', () => {
  const rows = Array.from({ length: 620 }, (_, i) => [
    i,
    Math.round(150 + 130 * Math.cos(i / 23)),
  ]);
  const curve = powerCurve(rows);
  durations.forEach((d, k) => {
    const means = rows
      .slice(d - 1)
      .map(
        (_, i) => rows.slice(i, i + d).reduce((sum, r) => sum + r[1], 0) / d,
      );
    expect(curve[k]).toBe(means.length ? Math.round(Math.max(...means)) : null);
  });
});
it('uses the 90 days before the selected ride without simulations or duplicate IDs', () => {
  const started = Date.UTC(2026, 11, 21);
  const ride = { started, id: 'current' };
  const days = [-91, -90, -4, -2, -1, 0, 3].map(n => ({
    started: started + n * 86400000,
    id: n === -1 ? 'current' : String(n),
    name: 'Ride',
    seconds: 100,
    ftp: 225,
    sim: n === -4,
    status: 'Synced',
  }));
  expect(previousRides(days, ride).map(r => r.id)).toEqual(['-90', '-2']);
});
it('keeps cumulative IF distinct from 30s W/bpm and excludes missing HR', () => {
  const rows = Array.from({ length: 60 }, (_, i) => [
    i,
    i === 0 ? 300 : 150,
    90,
    i === 40 ? 0 : i < 41 ? 100 : 150,
  ]);
  const r = rideSignals(rows, 250);
  expect(r.intensity[59]).toBeCloseTo(rideMetrics(rows, 250).np / 250, 8);
  expect(r.efficiency[29]).toBeCloseTo(1.55);
  expect(r.efficiency[30]).toBe(1.5);
  expect(r.efficiency[40]).toBeNaN();
  expect(r.efficiency[41]).toBe(1);
  expect(r.meanHR).toBe(116);
  expect(r.peak).toBe(150);
  expect(r.work).toBe(9);
});
