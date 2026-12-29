import {
  powerCurve,
  bestCurve,
  decoupling,
  effectivePower,
  rideEfficiency,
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
it('averages efficiency over 30s and excludes missing HR', () => {
  const rows = Array.from({ length: 60 }, (_, i) => [
    i,
    i === 0 ? 300 : 150,
    90,
    i === 40 ? 0 : i < 41 ? 100 : 150,
  ]);
  const r = rideSignals(rows);
  expect(r.efficiency[29]).toBeCloseTo((155 / 40) * (80 / 140));
  expect(r.efficiency[30]).toBeCloseTo((150 / 40) * (80 / 140));
  expect(r.efficiency[40]).toBeNaN();
  expect(r.efficiency[41]).toBeCloseTo((150 / 90) * (80 / 140));
  expect(r.meanHR).toBe(116);
  expect(r.peak).toBe(150);
  expect(r.work).toBe(9);
});
it('gives easy and hard rides the same efficiency at the same fitness', () => {
  const steady = (watts: number, hr: number) =>
    rideEfficiency(Array.from({ length: 100 }, (_, i) => [i, watts, 90, hr]));
  // Plain power / heart rate at 140 bpm.
  expect(steady(210, 140)).toBeCloseTo(1.5);
  // Heart rate starts from 60 and rises with power, so these are all one rider.
  expect(steady(157.5, 120)).toBeCloseTo(1.5);
  expect(steady(262.5, 160)).toBeCloseTo(1.5);
  // Twice the power at the same heart rate.
  expect(steady(420, 140)).toBeCloseTo(3);
  expect(steady(50, 75)).toBeNull();
});
it('needs the strap to have covered most of the ride', () => {
  const rows = (missing: number) =>
    Array.from({ length: 100 }, (_, i) => [i, 210, 90, i < missing ? 0 : 140]);
  expect(rideEfficiency(rows(20))).toBeCloseTo(1.5);
  expect(rideEfficiency(rows(21))).toBeNull();
  expect(rideEfficiency(rows(100))).toBeNull();
});
it('reports the share of power per heartbeat lost in the second half', () => {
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

// Intervals with 4 easy minutes around them. Heart rate jumps straight to `hr`.
const session = (
  reps: number,
  minutes: number,
  watts: number,
  hr: number,
  ftp = 270,
) => {
  const rows: number[][] = [];
  const ride = (seconds: number, power: number, bpm: number) => {
    for (let i = 0; i < seconds; i++) rows.push([rows.length, power, 90, bpm]);
  };
  ride(600, 150, 120);
  for (let i = 0; i < reps; i++) {
    ride(minutes * 60, watts, hr);
    ride(240, 130, 130);
  }
  return effectivePower(rows, ftp);
};
it('reads threshold and VO2 power at one heart rate', () => {
  // 3 minutes at 170 bpm is the measure, so it stays as ridden.
  expect(session(5, 3, 300, 170)).toEqual({
    zone2: null,
    threshold: null,
    vo2: { score: expect.closeTo(300), watts: 300, hr: 170 },
  });
  const { threshold } = session(2, 20, 260, 160);
  expect(threshold!.score).toBeCloseTo(260);
  // The same power at a lower heart rate is better.
  expect(session(2, 20, 260, 158).threshold!.score).toBeCloseTo(265.3, 1);
});
it('gives credit for holding the same power for longer', () => {
  const short = session(5, 3, 300, 170).vo2!.score;
  expect(session(5, 4, 300, 170).vo2!.score).toBeGreaterThan(short);
  // Longer efforts at the lower power that usually goes with them come out close.
  const long = session(5, 5, 285, 172).vo2!.score;
  expect(Math.abs(long / short - 1)).toBeLessThan(0.05);
});
it('sorts efforts by power and leaves out short, easy and odd ones', () => {
  const none = { zone2: null, threshold: null, vo2: null };
  expect(session(6, 1, 350, 170)).toEqual(none);
  expect(session(3, 4, 260, 160)).toEqual(none);
  expect(session(2, 20, 220, 150)).toEqual(none);
  // No strap, or a heart rate that says little about these efforts.
  expect(session(5, 3, 300, 0)).toEqual(none);
  expect(session(5, 3, 300, 150)).toEqual(none);
});
it('ignores the first 2 minutes and finds noisy efforts to the second', () => {
  const rows = Array.from({ length: 1200 }, (_, i) => {
    const on = i >= 400 && i < 690;
    const wobble = i % 2 ? 40 : -40;
    // Starts too hard, with heart rate still climbing.
    const watts = on ? (i < 520 ? 400 : 290 + wobble) : 120;
    return [i, watts, 90, on ? (i < 520 ? 130 : 170) : 120];
  });
  const { vo2 } = effectivePower(rows, 270);
  expect(vo2).toMatchObject({ watts: 290, hr: 170 });
  expect(vo2!.score).toBeCloseTo((290 * (1 + 60 / 180)) / (1 + 60 / 290));
  // A pause in the middle leaves two efforts that are both too short.
  const paused = rows.map(([t, ...r]) => [t >= 545 ? t + 60 : t, ...r]);
  expect(effectivePower(paused, 270).vo2).toBeNull();
});
it('keeps an uneven effort just above 90% of FTP in one piece', () => {
  // A minute above and a minute below the line, averaging 250 W.
  const rows = Array.from({ length: 2400 }, (_, i) => {
    const on = i >= 600 && i < 1800;
    const watts = Math.floor(i / 60) % 2 ? 225 : 275;
    return [i, on ? watts : 120, 90, on ? 160 : 120];
  });
  const { threshold } = effectivePower(rows, 270);
  // 20 minutes at 160 bpm is the measure, give or take finding the ends.
  expect(Math.abs(threshold!.score - 250)).toBeLessThan(1.5);
  // The same unevenness around 80% isn't a threshold effort.
  const easier = rows.map(([t, w, ...r]) => [t, w * 0.88, ...r]);
  expect(effectivePower(easier, 270).threshold).toBeNull();
});

describe('zone 2 power at 135 bpm', () => {
  // Parts of a ride as [minutes, watts, bpm], with an FTP of 270.
  const zone2 = (...parts: number[][]) => {
    const rows = parts.flatMap(([minutes, watts, hr]) =>
      Array.from({ length: minutes * 60 }, () => [0, watts, 90, hr]),
    );
    return effectivePower(
      rows.map(([, ...r], i) => [i, ...r]),
      270,
    ).zone2;
  };
  it('leaves out the first 5 minutes and everything outside zone 2', () => {
    const steady = { score: expect.closeTo(180), watts: 180, hr: 135 };
    expect(zone2([5, 180, 100], [40, 180, 135])).toEqual(steady);
    // An easy start and finish, or intervals afterwards, change nothing.
    expect(
      zone2([5, 120, 100], [5, 180, 110], [30, 180, 135], [10, 100, 120]),
    ).toEqual(steady);
    expect(
      zone2(
        [5, 180, 110],
        [30, 180, 135],
        [3, 300, 170],
        [4, 160, 155],
        [3, 300, 172],
        [4, 160, 158],
      ),
    ).toEqual(steady);
  });
  it('rewards the same power at a lower heart rate', () => {
    expect(zone2([40, 180, 130])!.score).toBeCloseTo((180 * 75) / 70);
  });
  it('needs 20 minutes in one go, at zone 2 power, with a strap', () => {
    expect(zone2([19, 180, 135])).toBeNull();
    expect(zone2([40, 220, 145])).toBeNull();
    expect(zone2([40, 130, 115])).toBeNull();
    expect(zone2([40, 180, 0])).toBeNull();
  });
  it('carries on through a short pause but not a long one', () => {
    const paused = (seconds: number) =>
      effectivePower(
        Array.from({ length: 1800 }, (_, i) => [
          i < 900 ? i : i + seconds,
          180,
          90,
          135,
        ]),
        270,
      ).zone2;
    expect(paused(60)!.watts).toBe(180);
    expect(paused(600)).toBeNull();
    // The same goes for not pedalling.
    expect(zone2([15, 180, 135], [1, 0, 135], [15, 180, 135])).not.toBeNull();
    expect(zone2([15, 180, 135], [5, 0, 135], [15, 180, 135])).toBeNull();
  });
});
