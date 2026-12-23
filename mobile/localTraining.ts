import Store from '@react-native-async-storage/async-storage';
import { initial, Plan } from './training';

type Summary = {
  id: string;
  started: number;
  seconds: number;
  avg: number;
  status: string;
};
type State = {
  version: number;
  plan: Plan;
  rides: Summary[];
  connected: false;
};
const stateKey = 'standalone:state';
const recording = (id: string) => 'standalone:recording:' + id;

// Serialise edits so that saving a ride cannot overwrite a calendar change.
let pending = Promise.resolve();
export function localTraining(path: string, data?: unknown): Promise<any> {
  const result = pending.then(() => run(path, data));
  pending = result.then(
    () => {},
    () => {},
  );
  return result;
}

async function run(path: string, data: any) {
  if (path.startsWith('ride/')) {
    const record = await Store.getItem(recording(path.slice(5)));
    if (!record) throw Error('Recording unavailable on this phone.');
    return JSON.parse(record);
  }
  const saved = await Store.getItem(stateKey);
  const state: State = JSON.parse(
    saved ??
      JSON.stringify({
        version: 0,
        plan: initial,
        rides: [],
        connected: false,
      }),
  );
  const { plan } = state;
  if (path === 'state') return state;
  if (path === 'ride') {
    const { samples, ...info } = data;
    if (!samples.length || state.rides.some(r => r.id === info.id)) return;
    const avg = Math.round(
      samples.reduce((n: number, s: number[]) => n + s[1], 0) / samples.length,
    );
    await Store.setItem(recording(info.id), JSON.stringify(data));
    state.rides.unshift({
      ...info,
      seconds: samples.length,
      avg,
      status: info.sim ? 'Simulation' : 'Saved locally',
    });
    state.rides.sort((a, b) => b.started - a.started);
  } else if (path === 'plan' || path === 'ftp') {
    if (data.version !== state.version)
      throw Error('Refresh your calendar and try again.');
    if (path === 'ftp') {
      if (!Number.isInteger(data.ftp) || data.ftp < 50 || data.ftp > 600)
        throw Error('Choose 50–600 W');
      plan.ftp = data.ftp;
    } else
      for (const change of data.changes) {
        if (change.action === 'schedule') {
          const workout = plan.workouts.find(w => w.id === change.workout);
          if (!workout) throw Error('Choose a workout from the library.');
          plan.sessions.push({
            id: 'local-' + state.version + '-' + plan.sessions.length,
            date: change.date,
            workout,
          });
        } else {
          const session = plan.sessions.find(s => s.id === change.session);
          if (!session) throw Error('Session no longer on the calendar.');
          if (change.action === 'move') session.date = change.date;
          else if (change.action === 'remove')
            plan.sessions = plan.sessions.filter(s => s !== session);
          else throw Error('Unsupported calendar change');
        }
      }
    state.version++;
  } else throw Error('This feature needs a hosted account.');
  await Store.setItem(stateKey, JSON.stringify(state));
  return state;
}
