import {
  monday,
  add,
  date,
  parse,
  weekOf,
  withSessionDate,
  indexCalendar,
  rideMetrics,
  duration,
} from '../calendar';
import { initial } from '../training';
const workout = initial.workouts[0];
const today = '2027-01-01';
const plan = {
  ...initial,
  sessions: ['2026-12-30', today, today, '2027-01-03', '2027-01-04'].map(
    (day, i) => ({ date: day, id: 's' + i, workout }),
  ),
};
const real = {
  id: 'a',
  name: 'Saturday spin',
  session: 's1',
  started: +parse(today),
  ftp: 220,
  seconds: 2172,
  status: 'Saved',
  sim: false,
};
const sim = {
  ...real,
  id: 'b',
  session: 's2',
  sim: true,
  started: real.started - 1000,
};
test('a week spanning New Year counts only real rides and still-available sessions', () => {
  const first = monday(today);
  expect(first).toBe('2026-12-28');
  const week = weekOf(indexCalendar(plan, [real, sim]), first, today, 220);
  expect(week.days.map(d => d.day)).toHaveLength(7);
  expect(week.days[6].day).toBe('2027-01-03');
  expect(week.days[4].rides.map(r => r.id)).toEqual(['b', 'a']);
  expect(week.days[4].planned.map(p => p.session.id)).toEqual(['s2']);
  expect(week.days[2].planned[0].session.id).toBe('s0');
  expect(week.remaining).toBe(3600);
  expect(week.actual).toBe(2172);
});
test('an early or late completion replaces the planned entry on the original day', () => {
  const index = indexCalendar(plan, [
    { ...real, started: +parse('2027-01-04') },
  ]);
  expect(index.get(today)?.sessions.map(s => s.id)).toEqual(['s2']);
  expect(index.get('2027-01-04')?.rides[0].id).toBe('a');
});
test('local calendar days survive a clock change and a leap day', () => {
  expect(add('2026-03-28', 2)).toBe('2026-03-30');
  expect(add('2024-03-01', -1)).toBe('2024-02-29');
  expect(date(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
});
test('ride previews use measured watts and recorded FTP, even on long rides', () => {
  const metrics = rideMetrics(
    Array.from({ length: 3600 }, (_, i) => [i, 240]),
    240,
  );
  expect(metrics.avg).toBe(240);
  expect(metrics.tss).toBe(100);
  expect(metrics.watts).toHaveLength(144);
  expect(metrics.watts.every(w => w === 240)).toBe(true);
  expect(duration(2172)).toBe('36:12');
  expect(duration(3672)).toBe('1:01:12');
});

test('moving a scheduled ride onto another workout preserves both sessions and recorded history', () => {
  const next = withSessionDate(plan, 's2', '2027-01-04');
  expect(plan.sessions[2].date).toBe(today);
  const calendar = indexCalendar(next, [real, sim]);
  expect(calendar.get('2027-01-04')!.sessions.map(s => s.id)).toEqual([
    's2',
    's4',
  ]);
  expect(calendar.get(today)!.sessions).toHaveLength(0);
  expect(calendar.get(today)!.rides).toHaveLength(2);
});
