import {
  powerCurve,
  bestCurve,
  decoupling,
  efficiencyFactor,
  previousRides,
  rideSignals,
  durations,
} from '../analysis';

it('compares rolling average watts at matching durations without spanning a pause', () => {
  // Two 20-second efforts with a pause between them.
  const rows = Array.from({ length: 40 }, (_, i) => [
    i + (i >= 20 ? 15 : 0),
    i < 20 ? 220 : 270,
  ]);
  const curve = powerCurve(rows);
  expect(curve.slice(0, 3)).toEqual([270, 270, null]);
  const sustained = powerCurve(Array.from({ length: 30 }, (_, i) => [i, 222]));
  expect(bestCurve([curve, sustained]).slice(0, 4)).toEqual([
    270,
    270,
    222,
    null,
  ]);
  expect(powerCurve([[1, 0]])[0]).toBeNull();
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
it('averages W/bpm over 30s and excludes missing HR', () => {
  const rows = Array.from({ length: 60 }, (_, i) => [
    i,
    i === 0 ? 300 : 150,
    90,
    i === 40 ? 0 : i < 41 ? 100 : 150,
  ]);
  const r = rideSignals(rows);
  expect(r.efficiency[29]).toBeCloseTo(1.55);
  expect(r.efficiency[30]).toBe(1.5);
  expect(r.efficiency[40]).toBeNaN();
  expect(r.efficiency[41]).toBe(1);
  expect(r.meanHR).toBe(116);
  expect(r.peak).toBe(150);
  expect(r.work).toBe(9);
});
it('divides normalised power by average heart rate only when the strap covered the ride', () => {
  const rows = (missing: number) =>
    Array.from({ length: 100 }, (_, i) => [i, 195, 90, i < missing ? 0 : 130]);
  expect(efficiencyFactor(rows(0))).toBeCloseTo(1.5);
  expect(efficiencyFactor(rows(20))).toBeCloseTo(1.5);
  expect(efficiencyFactor(rows(21))).toBeNull();
  expect(efficiencyFactor(rows(100))).toBeNull();
});
it('reports the share of Efficiency Factor lost in the second half', () => {
  const ride = (first: number, second: number) =>
    Array.from({ length: 200 }, (_, i) => [
      i,
      180,
      90,
      i < 100 ? first : second,
    ]);
  expect(decoupling(ride(120, 150))).toBeCloseTo(20);
  expect(decoupling(ride(150, 120))).toBeCloseTo(-25);
  expect(decoupling(ride(120, 0))).toBeNull();
});
