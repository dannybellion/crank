import { Plan, Session, stats } from './training';

const pad = (n: number) => String(n).padStart(2, '0');
export const date = (d = new Date()) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
// Calendar dates are local days, including when a week spans a clock change.
export const parse = (day: string) => new Date(day + 'T12:00:00');
export function add(day: string, n: number) {
  const d = parse(day);
  d.setDate(d.getDate() + n);
  return date(d);
}
export const monday = (day: string) =>
  add(day, -((parse(day).getDay() + 6) % 7));
export const pretty = (day: string) =>
  parse(day).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
export function duration(seconds: number) {
  const m = Math.floor(seconds / 60);
  if (seconds % 60)
    return (
      (m >= 60 ? Math.floor(m / 60) + ':' + pad(m % 60) : String(m)) +
      ':' +
      pad(seconds % 60)
    );
  return m < 60
    ? m + ' min'
    : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
}
export function clock(seconds: number) {
  const m = Math.floor(seconds / 60),
    s = pad(seconds % 60);
  return m < 60
    ? m + ':' + s
    : Math.floor(m / 60) + ':' + pad(m % 60) + ':' + s;
}
export type Recording = {
  id: string;
  session?: string;
  name: string;
  started: number;
  seconds: number;
  avg?: number;
  ftp: number;
  sim?: boolean;
  status: string;
  samples?: number[][];
};
export type Day = { day: string; sessions: Session[]; rides: Recording[] };
export function withSessionDate(plan: Plan, id: string, day: string): Plan {
  return {
    ...plan,
    sessions: plan.sessions.map(session =>
      session.id === id ? { ...session, date: day } : session,
    ),
  };
}
export function indexCalendar(plan: Plan, rides: Recording[]) {
  const days = new Map<string, Day>();
  function get(day: string) {
    let data = days.get(day);
    if (!data) {
      data = { day, sessions: [], rides: [] };
      days.set(day, data);
    }
    return data;
  }
  const finished = new Set<string>();
  for (const r of rides) {
    get(date(new Date(r.started))).rides.push(r);
    if (r.session && !r.sim) finished.add(r.session);
  }
  for (const session of plan.sessions) {
    if (!finished.has(session.id)) get(session.date).sessions.push(session);
  }
  for (const d of days.values()) d.rides.sort((a, b) => a.started - b.started);
  return days;
}
export function weekOf(
  index: Map<string, Day>,
  start: string,
  today: string,
  ftp: number,
) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = add(start, i);
    const { sessions, rides } = index.get(day) ?? { sessions: [], rides: [] };
    return {
      day,
      rides,
      planned: sessions.map(session => ({
        session,
        ...stats(session.workout, ftp),
      })),
    };
  });
  let actual = 0,
    remaining = 0;
  for (const d of days) {
    for (const r of d.rides) if (!r.sim) actual += r.seconds;
    if (d.day >= today) for (const p of d.planned) remaining += p.seconds;
  }
  return { days, actual, remaining };
}

// Use the same 30-second rolling power calculation in the list and full ride.
export function rideMetrics(rows: number[][], ftp: number) {
  let sum = 0,
    rolling = 0,
    p4 = 0;
  const bins = Math.min(144, rows.length);
  const watts = Array<number>(bins).fill(0);
  const counts = Array<number>(bins).fill(0);
  rows.forEach((s, i) => {
    sum += s[1];
    rolling += s[1] - (i >= 30 ? rows[i - 30][1] : 0);
    p4 += (rolling / Math.min(30, i + 1)) ** 4;
    const bin = Math.floor((i * bins) / rows.length);
    watts[bin] += s[1];
    counts[bin]++;
  });
  const np = (p4 / rows.length) ** 0.25;
  return {
    np,
    avg: Math.round(sum / rows.length),
    tss: Math.round((rows.length * (np / ftp) ** 2) / 36),
    watts: watts.map((w, i) => Math.round(w / counts[i])),
  };
}
