import React from 'react';
import {
  act,
  create,
  ReactTestRenderer,
  ReactTestInstance,
} from 'react-test-renderer';
import {
  Alert,
  Keyboard,
  Linking,
  NativeModules,
  Text,
  TextInput,
  ScrollView,
  View,
} from 'react-native';
import Store from '@react-native-async-storage/async-storage';
import App from '../App';
import Agenda from '../Agenda';
import { heart } from '../Palette';
import RideAnalysis from '../RideAnalysis';
import { initial } from '../training';
const prefix = 'crank:https://crank.test:tester:';
const originalFetch = globalThis.fetch;
jest.mock('../deployment', () => ({
  deployment: { origin: 'https://crank.test', migrateLegacy: false },
}));
jest.mock('react-native-app-auth', () => ({}));
jest.mock('../account', () => ({
  ...jest.requireActual('../account'),
  nativeAuth: { enabled: true, sendEmail: jest.fn(), verify: jest.fn() },
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-keychain', () => ({
  getGenericPassword: async () => ({
    username: 'crank',
    password: JSON.stringify({
      rider: 'tester',
      clientId: 'phone',
      accessToken: 'access',
      refreshToken: 'refresh',
      expires: Date.now() + 3600000,
    }),
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: 'Provider',
  useSafeAreaInsets: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
  SafeAreaView: 'SafeAreaView',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Path: 'Path',
  Polyline: 'Polyline',
  Defs: 'Defs',
  Rect: 'Rect',
  Circle: 'Circle',
  Stop: 'Stop',
  LinearGradient: 'LinearGradient',
  Line: 'Line',
}));
jest.mock(
  'lucide-react-native',
  () => new Proxy({}, { get: (_, key) => String(key) }),
);

jest.mock('../update', () => ({
  installed: '1.8.0',
  useUpdate: () => ({
    update: { version: '1.9.0', url: '' },
    title: 'Update',
    install: mockInstall,
    check: jest.fn(),
  }),
}));
const mockInstall = jest.fn();

const trainer = { id: 'bike', name: 'KICKR CORE' };
let app: ReactTestRenderer;
const button = (title: string) =>
  app.root
    .findAllByProps({ accessibilityLabel: title })
    .find(x => x.props.onPress);
const press = async (node: ReactTestInstance) => {
  await act(async () => {
    await node.props.onPress();
  });
};
const texts = () => app.root.findAllByType(Text).map(t => t.props.children);

beforeEach(async () => {
  jest.useFakeTimers();
  await Store.clear();
  globalThis.fetch = jest.fn().mockRejectedValue(Error('Offline'));
  await Store.setItem(
    prefix + 'cache',
    JSON.stringify({
      plan: initial,
      version: 0,
      rides: [],
      rider: 'tester',
    }),
  );
  NativeModules.Ride = {
    call: jest.fn(async (op: string) =>
      JSON.stringify(op === 'devices' ? [trainer] : {}),
    ),
  };
  await act(async () => {
    app = create(<App />);
  });
});
// Text outside a <Text> closes the app in release builds, but not in tests.
function strayText(node: any, inside = false): string[] {
  if (node == null) return [];
  if (typeof node === 'string') return inside ? [] : [node];
  if (Array.isArray(node)) return node.flatMap(n => strayText(n, inside));
  return strayText(node.children, inside || node.type === 'Text');
}
afterEach(async () => {
  expect(strayText(app.toJSON())).toEqual([]);
  await act(async () => app.unmount());
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
});

async function scan() {
  await press(
    app.root
      .findAllByProps({ accessibilityRole: 'tab' })
      .filter(p => p.props.onPress)[3],
  );
  await press(button('Find devices')!);
  await act(async () => {
    jest.advanceTimersByTime(1100);
  });
  expect(texts()).toContain(trainer.name);
}

it('confirms trainer selection in the scan result after tapping Use as trainer', async () => {
  await scan();
  await press(button('Use as trainer')!);
  expect(texts().filter(t => t === trainer.name)).toHaveLength(2);
  expect(JSON.parse((await Store.getItem(prefix + 'devices'))!)).toMatchObject({
    trainer: trainer.id,
    sim: false,
  });
  expect(button('Use as trainer')).toBeUndefined();
  expect(texts()).toContain('Trainer selected');

  expect(texts()).toContain('Connects when you start a ride.');
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(texts()).toContain('Trainer selected');
  await press(button('Forget trainer')!);
  expect(texts()).not.toContain('Trainer selected');
  expect(button('Use as trainer')).toBeDefined();
});

it('confirms the HR role independently and allows a change of role', async () => {
  await scan();
  await press(button('Use as HR')!);
  expect(texts()).toContain('Heart rate monitor selected');
  expect(button('Use as HR')).toBeUndefined();
  await press(button('Forget heart rate monitor')!);
  await press(button('Use as trainer')!);
  expect(texts()).toContain('Trainer selected');
});

it('shows a saved trainer after scanning again and explains simulation', async () => {
  await Store.setItem(
    prefix + 'devices',
    JSON.stringify({
      trainer: trainer.id,
      trainerName: trainer.name,
      sim: true,
    }),
  );
  await act(async () => app.unmount());
  await act(async () => {
    app = create(<App />);
  });
  await scan();
  expect(texts()).toContain('Trainer selected');
  expect(texts()).toContain('Simulated rides skip Bluetooth.');
  await press(button('Turn off simulation')!);
  expect(texts()).toContain('Connects when you start a ride.');
});

it('hides the count on an endurance ride, preserves real cues and sends the right ride actions', async () => {
  const step = { seconds: 120, ftp: 70 };
  const ride = {
    active: true,
    index: 2,
    steps: [step, step, step, step],
    at: 10,
    elapsed: 250,
    ftp: 260,
    percent: 100,
    target: 182,
    power: 181,
    hr: 123,
    rpm: 88,
    sim: true,
    name: 'Zone 2',
    notice: '',
  };
  const call = jest.fn(async (op: string) =>
    JSON.stringify(op === 'state' ? ride : {}),
  );
  NativeModules.Ride.call = call;
  const tick = async () =>
    act(async () => {
      jest.advanceTimersByTime(500);
    });
  await tick();
  expect(texts().filter(t => /interval \d/i.test(String(t)))).toEqual([]);
  expect(texts()).toContain('182 W · 02:00');
  expect(texts()).not.toContain('Hold a smooth cadence');
  expect(texts()).toContain('01:50');
  for (const [title, op] of [
    ['Lower intensity', 'minus'],
    ['Raise intensity', 'plus'],
    ['Restart interval', 'repeat'],
    ['Add one minute', 'extend'],
    ['Skip interval', 'skip'],
  ]) {
    await press(button(title)!);
    expect(call).toHaveBeenCalledWith(op, '{}');
  }
  Object.assign(step, { message: 'Stay seated' });
  await tick();
  expect(texts()).toContain('Stay seated');
  Object.assign(ride, { paused: true, autoPaused: true });
  await tick();
  expect(texts()).toContain('Start pedalling to resume');
  expect(button('Resume ride')).toBeDefined();
  Object.assign(ride, { paused: false, autoPaused: false });
  ride.notice = 'Trainer disconnected';
  await tick();
  expect(texts()).toContain('Trainer disconnected');
  expect(texts()).not.toContain('Stay seated');
});

it('shows a new target as soon as an intensity change is sent', async () => {
  const ride = {
    active: true,
    index: 0,
    steps: [{ seconds: 120, ftp: 70 }],
    at: 10,
    elapsed: 10,
    ftp: 200,
    percent: 100,
    target: 140,
    power: 139,
    name: 'Zone 2',
  };
  NativeModules.Ride.call = jest.fn(async (op: string) => {
    if (op === 'plus') Object.assign(ride, { percent: 101, target: 141 });
    return JSON.stringify(op === 'state' ? ride : {});
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
  });
  expect(texts()).toContain(140);
  // No timers run here, so the reading has to come from the press itself.
  await press(button('Raise intensity')!);
  expect(texts()).toContain(141);
});

it('keeps the warm-up and reaches the cursor after 31:51 and 50:00, including a background gap', async () => {
  const ride = {
    active: true,
    index: 2,
    at: 360,
    elapsed: 600,
    ftp: 270,
    percent: 93,
    target: 176,
    power: 177,
    hr: 141,
    rpm: 93,
    name: 'zone 2 50',
    steps: [
      { seconds: 120, ftp: 50 },
      { seconds: 120, ftp: 60 },
      { seconds: 2700, ftp: 70 },
      { seconds: 60, ftp: 40 },
    ],
  };
  const values: number[] = Array.from({ length: 3000 }, (_, i) =>
    i < 120 ? 135 : i < 240 ? 162 : i < 2940 ? 177 : 100,
  );
  values[1421] = 0;
  NativeModules.Ride.call = jest.fn(async (op: string, data: string) => {
    if (op !== 'state') return '{}';
    const { traceFrom = Math.max(0, ride.elapsed - 600) } = JSON.parse(data);
    return JSON.stringify({
      ...ride,
      trace: values.slice(traceFrom, ride.elapsed),
      heartTrace: values.slice(traceFrom, ride.elapsed).map(v => (v ? 140 : 0)),
    });
  });
  async function plot() {
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    const line = app.root.findAllByProps({ strokeWidth: 2.2 })[0];
    return line.props.points
      .split(' ')
      .map((pair: string) => pair.split(',').map(Number));
  }
  const first = await plot();
  expect(first[0][0]).toBe(0);
  Object.assign(ride, { at: 1671, elapsed: 1911 });
  const middle = await plot();
  expect(middle[0]).toEqual(first[0]);
  const hr = app.root.findAllByProps({ stroke: heart })[0].props.d;
  expect(hr.startsWith('M0.00 ')).toBe(true);
  expect(hr.split('M')).toHaveLength(3);
  expect(hr).toContain('L382.00 ');
  expect(middle[middle.length - 1][0]).toBeCloseTo(382.2);
  Object.assign(ride, { index: 3, at: 60, elapsed: 3000 });
  const end = await plot();
  expect(end[0]).toEqual(first[0]);
  expect(end[end.length - 1][0]).toBe(600);
  expect(end.length).toBeLessThanOrEqual(1204);
  expect(end.some(([x]: number[]) => Math.abs(x - 284.2) < 0.001)).toBe(true);
});

it('keeps earlier power aligned after skipping or restarting an interval', async () => {
  const ride = {
    active: true,
    name: 'Short',
    index: 1,
    at: 10,
    elapsed: 40,
    ftp: 200,
    percent: 100,
    steps: [
      { seconds: 120, ftp: 50 },
      { seconds: 120, ftp: 70 },
    ],
    edits: [{ index: 0, seconds: 30, restart: false }],
  };
  NativeModules.Ride.call = jest.fn(async (op: string, data: string) => {
    const { traceFrom = 0 } = JSON.parse(data);
    return JSON.stringify(
      op === 'state'
        ? { ...ride, trace: Array(ride.elapsed - traceFrom).fill(122) }
        : {},
    );
  });
  async function checkLine(end: number) {
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    const line = app.root.findAllByProps({ strokeWidth: 2.2 })[0];
    const points = line.props.points.split(' ');
    expect(Number(points[0].split(',')[0])).toBe(0);
    expect(Number(points[points.length - 1].split(',')[0])).toBeCloseTo(end);
    const [whole, near] = app.root.findAllByProps({ stroke: '#ecf3ff' });
    expect(whole.props.x1).toBeCloseTo(end);
    // The close-up keeps the rider's position in the middle.
    expect(near.props.x1).toBe(300);
  }
  // Skip at 30 s, then ride 10 s of the final 120 s. 40/150 of the graph.
  await checkLine(160);
  ride.edits.push({ index: 1, seconds: 10, restart: true });
  Object.assign(ride, { elapsed: 48, at: 8 });
  // Restart adds the ten seconds already ridden. 48/160 of the graph.
  await checkLine(180);
});

async function reopen() {
  await act(async () => app.unmount());
  await act(async () => {
    app = create(<App />);
  });
}
it('resumes the remaining setup, keeps both sensor choices and never repeats it after completion', async () => {
  await Store.setItem(prefix + 'tour', 'ftp');
  await reopen();
  expect(texts()).toContain('Set your FTP');
  await press(button('Keep 200 W for now')!);
  expect(texts()).toContain('Find your trainer');
  await press(button('Find devices')!);
  await act(async () => {
    jest.advanceTimersByTime(1100);
  });
  await press(button('Select KICKR CORE')!);
  await press(button('Continue')!);
  await reopen();
  expect(texts()).toContain('Add heart rate');
  NativeModules.Ride.call = jest.fn(async (op: string) =>
    JSON.stringify(
      op === 'devices' ? [trainer, { id: 'hr', name: 'Strap' }] : {},
    ),
  );
  await press(button('Find devices')!);
  await act(async () => {
    jest.advanceTimersByTime(1100);
  });
  expect(button('Select KICKR CORE')).toBeUndefined();
  await press(button('Select Strap')!);
  await press(button('Open calendar')!);
  await reopen();
  expect(texts()).toContain('Calendar');
  expect(JSON.parse((await Store.getItem(prefix + 'devices'))!)).toMatchObject({
    trainer: 'bike',
    strap: 'hr',
  });
});
it('offers the real cached profile once on a paired phone and allows offline deferral', async () => {
  const { Account } = require('../account');
  const account = new Account({
    rider: 'original',
    clientId: '',
    accessToken: 'old',
  });
  const restore = jest.spyOn(Account, 'restore').mockResolvedValue(account);
  try {
    await Store.setItem(
      account.key('cache'),
      JSON.stringify({
        plan: { ...initial, ftp: 270 },
        version: 5,
        rides: [{ id: '1', started: Date.now(), seconds: 20 }],
      }),
    );
    await reopen();
    expect(texts()).toEqual(expect.arrayContaining([270, 1, 3]));
    await press(button('Maybe later')!);
    await reopen();
    expect(texts()).toContain('Calendar');
    expect(button('Maybe later')).toBeUndefined();
    await press(
      app.root
        .findAllByProps({ accessibilityRole: 'tab' })
        .filter(p => p.props.onPress)[3],
    );
    await press(button('Link account')!);
    expect(button('Create account')).toBeDefined();
  } finally {
    restore.mockRestore();
  }
});

it.each([
  ['Get started', true],
  ['Sign in', false],
] as const)(
  'opens the email flow directly from %s',
  async (title, createAccount) => {
    const { Account, nativeAuth } = require('../account');
    const restore = jest.spyOn(Account, 'restore').mockResolvedValue(null);
    const complete = jest.spyOn(Account, 'fromClerk').mockResolvedValue(
      new Account({
        rider: 'tester',
        clientId: 'existing',
        expires: Date.now() + 100000,
      }),
    );
    try {
      await reopen();
      await press(button(title)!);
      await press(button('Continue with email')!);
      const type = async (label: string, value: string) =>
        act(async () => {
          app.root
            .findAllByProps({ accessibilityLabel: label })
            .find(p => p.props.onChangeText)!
            .props.onChangeText(value);
        });
      await type('Email address', 'rider@example.com');
      await press(button('Send code')!);
      expect(nativeAuth.sendEmail).toHaveBeenCalledWith(
        'rider@example.com',
        createAccount,
      );
      await type('Verification code', '234567');
      await press(button('Verify and continue')!);
      expect(nativeAuth.verify).toHaveBeenCalledWith('234567', createAccount);
      expect(complete).toHaveBeenCalled();
      expect(texts()).toContain('Calendar');
    } finally {
      restore.mockRestore();
      complete.mockRestore();
    }
  },
);

it('opens a planned workout and a recorded ride straight from the same calendar day', async () => {
  const { date, pretty } = require('../calendar');
  const now = date();
  const workout = initial.workouts[1];
  await Store.setItem(
    prefix + 'cache',
    JSON.stringify({
      rider: 'tester',
      version: 3,
      plan: { ...initial, sessions: [{ id: 's', date: now, workout }] },
      rides: [
        {
          id: 'record',
          name: 'Easy spin',
          seconds: 60,
          samples: Array.from({ length: 60 }, (_, i) => [
            i,
            160,
            85,
            120,
            160,
            0,
          ]),
          started: Date.now(),
          ftp: 200,
          avg: 160,
          status: 'Saved',
        },
      ],
    }),
  );
  await reopen();
  const item = (name: string) =>
    app.root.findAll(
      n => n.props.onPress && n.props.accessibilityLabel?.includes(name),
    )[0];
  expect(item('Easy spin').props.accessibilityLabel).toContain('160 W avg');
  expect(item('Easy spin').props.accessibilityLabel).toContain('Completed');
  expect(item('Easy spin').props.onLongPress).toBeUndefined();
  expect(item(workout.name).props.onLongPress).toEqual(expect.any(Function));
  expect(texts()).not.toContain('COMPLETED');
  await press(item(workout.name));
  expect(button('Reschedule')).toBeDefined();
  await press(button('Reschedule')!);
  expect(button('Plan for ' + pretty(now))).toBeDefined();
  await press(
    app.root
      .findAllByProps({ accessibilityRole: 'tab' })
      .filter(x => x.props.onPress)[0],
  );
  await press(item('Easy spin'));
  expect(texts()).toContain('Easy spin');
  expect(texts()).not.toContain('Ride summary');
  expect(texts()).not.toContain('RIDE COMPLETE');
  expect(texts()).not.toContain('Ride profile');
  await press(button('Ride details')!);
  expect(texts()).toContainEqual(expect.stringContaining('200 W FTP'));
  await press(button('Ride details')!);
  expect(texts()).not.toContainEqual(expect.stringContaining('200 W FTP'));
  const analysis = app.root.findByType(RideAnalysis);
  await act(async () => {
    analysis
      .findAllByType(View)
      .find(v => v.props.onLayout)!
      .props.onLayout({ nativeEvent: { layout: { width: 354, height: 400 } } });
  });
  expect(texts()).not.toContain('Tap the chart for readings at any point.');
  expect(button('Chart options')).toBeUndefined();
  for (const name of ['Power', 'Target', 'Heart rate', 'Efficiency'])
    expect(texts()).toContain(name);
  expect(button('Power curve')).toBeDefined();
  // The card shows a few numbers at rest and opens to all of them.
  expect(button('Ride stats')!.props.accessibilityState.expanded).toBe(false);
  expect(texts()).toContain('Efficiency');
  await press(button('Ride stats')!);
  expect(button('Ride stats')!.props.accessibilityState.expanded).toBe(true);
  await press(button('Back to calendar')!);
  await press(button('Plan for ' + pretty(now))!);
  expect(texts()).toContain('Plan a ride');
  expect(texts()).toContain(pretty(now));
});
it('opens at Monday and keeps scrolling into history without growing the mounted list', async () => {
  const { parse, pretty, add } = require('../calendar');
  const monday = '2026-12-21';
  jest.setSystemTime(parse(monday));
  await Store.setItem(
    prefix + 'cache',
    JSON.stringify({
      rider: 'tester',
      version: 3,
      plan: initial,
      rides: [
        {
          id: 'sun',
          name: 'Sunday spin',
          started: +parse('2026-12-20'),
          seconds: 3600,
          status: 'Synced',
        },
      ],
    }),
  );
  await reopen();
  const list = () => app.root.findByType(ScrollView);
  const initialScroll = jest.fn();
  list().instance.scrollTo = initialScroll;
  const layout = (y: number, height: number) => ({
    nativeEvent: { layout: { y, height } },
  });
  const rows = () =>
    app.root
      .findAllByType(View)
      .filter(v => v.props.collapsable === false && v.props.onLayout);
  const heading = rows().find(v =>
    v.findAllByType(Text).some(t => t.props.children === '21–27 Dec'),
  )!;
  const dateRows = () =>
    rows().filter(
      v =>
        v.findAll(n => n.props.accessibilityLabel?.startsWith('Plan for '))
          .length,
    );
  expect(dateRows()).toHaveLength(49);
  expect(texts()).toContain('Sunday spin');
  const measureDays = () =>
    dateRows().forEach((v, i) =>
      v.props.onLayout(layout(Math.floor(i / 7) * 560 + 40 + (i % 7) * 74, 74)),
    );
  act(() => {
    list().props.onLayout(layout(0, 600));
    heading.props.onLayout(layout(1680, 40));
    measureDays();
  });
  expect(initialScroll).toHaveBeenCalledWith({ y: 1680, animated: false });
  const scroll = (y: number) =>
    act(() => list().props.onScroll({ nativeEvent: { contentOffset: { y } } }));
  scroll(1520);
  expect(initialScroll).toHaveBeenCalledTimes(1);
  scroll(910);
  expect(button('Plan for ' + pretty(add(monday, -35)))).toBeUndefined();
  const settle = () =>
    act(() => {
      jest.advanceTimersByTime(150);
    });
  settle();
  expect(button('Plan for ' + pretty(add(monday, -35)))).toBeDefined();
  expect(button('Plan for ' + pretty(add(monday, 21)))).toBeUndefined();
  expect(dateRows()).toHaveLength(49);
  expect(initialScroll).toHaveBeenCalledTimes(1);
  // After the native list anchors the same rows, scroll back through
  // the original week and on into January.
  act(measureDays);
  expect(initialScroll).toHaveBeenLastCalledWith({ y: 2030, animated: false });
  scroll(2810);
  settle();
  act(measureDays);
  expect(initialScroll).toHaveBeenLastCalledWith({ y: 1690, animated: false });
  scroll(2810);
  settle();
  expect(button('Plan for ' + pretty(add(monday, 35)))).toBeDefined();
  expect(texts()).toContain('January 2027');
  expect(initialScroll).toHaveBeenCalledTimes(3);
  await press(button('Today')!);
  expect(button('Plan for ' + pretty(add(monday, 21)))).toBeDefined();
});
it('supports jumping by week and month and returning to today', async () => {
  const { date, add, pretty, monday } = require('../calendar');
  const today = date();
  await press(button('Next week')!);
  expect(button('Plan for ' + pretty(today))).toBeDefined();
  expect(button('Plan for ' + pretty(add(monday(today), 28)))).toBeDefined();
  expect(button('Plan for ' + pretty(add(monday(today), 7)))).toBeDefined();
  await press(button('Show month')!);
  await press(button('Next month')!);
  const jump = add(add(today, 7).slice(0, 8) + '01', 40);
  await press(button(pretty(jump))!);
  expect(button('Plan for ' + pretty(jump))).toBeDefined();
  await press(button('Today')!);
  expect(button('Plan for ' + pretty(today))).toBeDefined();
});

it('uses the recording FTP and stores only a compact profile for an offline return', async () => {
  const started = Date.now();
  const state = {
    plan: { ...initial, ftp: 300 },
    version: 1,
    rider: 'tester',
    rides: [
      {
        id: 'work',
        name: 'Threshold blocks',
        started,
        ftp: 180,
        seconds: 1800,
        avg: 180,
        status: 'Synced',
      },
    ],
  };
  globalThis.fetch = jest.fn(async (url: any) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.endsWith('/state')
        ? state
        : {
            samples: Array.from({ length: 1800 }, (_, i) => [
              i,
              180,
              90,
              130,
              180,
              0,
            ]),
          },
  })) as any;
  await reopen();
  expect(texts()).toContain('30 min  ·  180 W avg  ·  50 TSS');
  const preview = await Store.getItem(prefix + 'previews');
  expect(preview).not.toContain('samples');
  expect(JSON.parse(preview!)[0][1].watts.length).toBeLessThanOrEqual(144);
  globalThis.fetch = jest.fn().mockRejectedValue(Error('Offline'));
  await reopen();
  expect(texts()).toContain('30 min  ·  180 W avg  ·  50 TSS');
});

it('keeps every day and the Thursday workout visible after choosing Saturday', async () => {
  const { add, pretty, parse } = require('../calendar');
  jest.setSystemTime(parse('2026-12-19'));
  const workout = initial.workouts[1];
  await Store.setItem(
    prefix + 'cache',
    JSON.stringify({
      rider: 'tester',
      version: 2,
      plan: {
        ...initial,
        sessions: [
          { id: 'thu', date: '2026-12-24', workout },
          { id: 'sat', date: '2026-12-26', workout: initial.workouts[0] },
        ],
      },
      rides: [],
    }),
  );
  await reopen();
  await press(button('Show month')!);
  await press(button(pretty('2026-12-26'))!);
  for (let i = 0; i < 14; i++)
    expect(button('Plan for ' + pretty(add('2026-12-21', i)))).toBeDefined();
  expect(texts()).toEqual(
    expect.arrayContaining([workout.name, 'MON', 'THU', 'SAT']),
  );
  expect(texts()).not.toContain('PLANNED');
  expect(button('Show earlier days')).toBeUndefined();
  await press(button('Plan for ' + pretty('2026-12-25'))!);
  expect(texts()).toContain(pretty('2026-12-25'));
});

it('drills into an intensity and clears a search without losing the group', async () => {
  await press(
    app.root
      .findAllByProps({ accessibilityRole: 'tab' })
      .filter(x => x.props.onPress)[2],
  );
  const search = async (query: string) => {
    const field = app.root
      .findAllByProps({ accessibilityLabel: 'Search workouts' })
      .find(n => n.props.onChangeText)!;
    await act(async () => field.props.onChangeText(query));
  };
  expect(button('Anaerobic')?.props.disabled).toBe(true);
  expect(texts()).not.toContain('STEADY MILES');
  await press(button('Endurance')!);
  expect(texts()).toContain('STEADY MILES');
  await search('sweet');
  expect(texts()).toContain('No workouts match your search.');
  await press(button('Clear search')!);
  expect(texts()).toContain('STEADY MILES');
  await press(button('All intensities')!);
  await search('vo2');
  expect(texts()).toContain('VO₂ MAX');
  expect(texts()).not.toContain('STEADY MILES');
  await press(button('Clear search')!);
  expect(button('Endurance')).toBeDefined();
});

it('persists consecutive drag moves with the latest version without reloading the whole agenda', async () => {
  const { date, add } = require('../calendar');
  const today = date();
  const original = {
    plan: {
      ...initial,
      sessions: [{ id: 'ride', date: today, workout: initial.workouts[0] }],
    },
    rider: 'tester',
    version: 5,
    rides: [],
  };
  await Store.setItem(prefix + 'cache', JSON.stringify(original));
  await reopen();
  const requests: any[] = [];
  globalThis.fetch = jest.fn(async (url, options) => {
    requests.push([url, JSON.parse(options.body)]);
    return {
      ok: true,
      status: 200,
      json: async () => ({ version: 5 + requests.length }),
    };
  }) as any;
  for (let i = 1; i <= 2; i++) {
    const day = add(today, i);
    await act(async () => {
      await app.root.findByType(Agenda).props.moveSession('ride', day);
    });
    expect(requests).toHaveLength(i);
    expect(requests[i - 1]).toEqual([
      expect.stringMatching(/\/plan$/),
      {
        version: i + 4,
        changes: [{ action: 'move', session: 'ride', date: day }],
      },
    ]);
    const saved = JSON.parse((await Store.getItem(prefix + 'cache'))!);
    expect(saved).toEqual({
      ...original,
      version: 5 + i,
      plan: {
        ...original.plan,
        sessions: [{ ...original.plan.sessions[0], date: day }],
      },
    });
  }
});

it('replaces sensors from the player without starting or finishing a second ride', async () => {
  await scan();
  await press(button('Use as trainer')!);
  const ride = {
    active: true,
    index: 0,
    at: 1,
    elapsed: 1,
    steps: [{ seconds: 100, ftp: 60 }],
    name: 'Endurance',
    ftp: 250,
    trainerReady: true,
    sim: false,
    trace: [150],
    heartTrace: [110],
    power: 150,
    percent: 100,
    target: 150,
  };
  const strap = { id: 'hr', name: 'Chest strap' };
  const bridge = jest.fn(async (op: string) =>
    JSON.stringify(
      op === 'state' ? ride : op === 'devices' ? [trainer, strap] : {},
    ),
  );
  NativeModules.Ride.call = bridge;
  await act(async () => {
    jest.advanceTimersByTime(1200);
  });
  await press(button('Bluetooth devices')!);
  expect(texts()).toContain('Connected');
  expect(button('Start ride')).toBeUndefined();
  await press(button('Use as HR')!);
  expect(bridge).toHaveBeenCalledWith(
    'selectDevice',
    JSON.stringify({ role: 'strap', ...strap }),
  );
  await press(button('Forget trainer')!);
  expect(bridge).toHaveBeenCalledWith(
    'selectDevice',
    JSON.stringify({ role: 'trainer', id: '', name: '' }),
  );
  await press(button('Use as trainer')!);
  expect(bridge).toHaveBeenCalledWith(
    'selectDevice',
    JSON.stringify({ role: 'trainer', ...trainer }),
  );
  await press(button('Back to ride')!);
  expect(button('Pause ride')).toBeDefined();
  expect(bridge.mock.calls.map(([op]) => op)).not.toContain('start');
  expect(bridge.mock.calls.map(([op]) => op)).not.toContain('finish');
});

it('loads past power only on the curve page and reuses the per-rider cache offline', async () => {
  const samples = Array.from({ length: 20 }, (_, i) => [i, 124, 89, 0, 120, 0]);
  const ride = {
    id: 'selected',
    started: Date.now(),
    samples,
    ftp: 220,
    seconds: 2,
    name: 'Test',
    status: 'Synced',
  };
  const past = {
    ...ride,
    id: 'previous',
    started: ride.started - 86400000,
    samples: undefined,
  };
  const cacheKey = prefix + 'powerCurves';
  const fetchRide = jest.fn(async () => ({
    samples: [
      ...Array.from({ length: 20 }, (_, i) => [i, 244, 91, 129, 240, 0]),
    ],
  }));
  for (const online of [true, false]) {
    let panel!: ReactTestRenderer;
    await act(async () => {
      panel = create(
        <RideAnalysis
          ride={ride}
          rides={[past, ride]}
          fetchRide={fetchRide}
          cacheKey={cacheKey}
          np={124}
          online={online}
        />,
      );
    });
    await act(async () => {
      panel.root
        .findAllByType(View)
        .find(v => v.props.onLayout)!
        .props.onLayout({
          nativeEvent: { layout: { width: 354, height: 400 } },
        });
    });
    expect(fetchRide).toHaveBeenCalledTimes(online ? 0 : 1);
    expect(
      panel.root
        .findAllByType(Text)
        .some(t => t.props.children === 'Efficiency'),
    ).toBe(false);
    await act(async () => {
      panel.root
        .findAllByType(ScrollView)
        .find(v => v.props.horizontal)!
        .props.onMomentumScrollEnd({
          nativeEvent: { contentOffset: { x: 354 } },
        });
    });
    expect(fetchRide).toHaveBeenCalledTimes(1);
    expect(fetchRide).toHaveBeenCalledWith('previous');
    expect(
      panel.root.findAllByType(Text).some(t => t.props.children === '244 W'),
    ).toBe(true);
    await act(async () => panel.unmount());
  }
});

it('opens efficiency across earlier rides from the ride summary', async () => {
  const started = Date.UTC(2026, 11, 20, 12);
  const at = (id: string, days: number, watts: number) => ({
    id,
    name: id,
    started: started - days * 86400000,
    ftp: 220,
    seconds: 40,
    status: 'Synced',
    samples: Array.from({ length: 40 }, (_, i) => [i, watts, 90, 100, 150, 0]),
  });
  const ride = at('Today', 0, 160);
  const earlier = at('Tempo', 7, 140);
  const cacheKey = prefix + 'powerCurves';
  // A cache written before efficiency existed holds bare curves.
  await Store.setItem(cacheKey, JSON.stringify([['Tempo', [140]]]));
  let panel!: ReactTestRenderer;
  await act(async () => {
    panel = create(
      <RideAnalysis
        ride={ride}
        rides={[{ ...earlier, samples: undefined }, ride]}
        fetchRide={async () => earlier}
        cacheKey={cacheKey}
        np={160}
        online
      />,
    );
  });
  await act(async () => {
    panel.root
      .findAllByType(View)
      .find(v => v.props.onLayout)!
      .props.onLayout({ nativeEvent: { layout: { width: 354, height: 400 } } });
  });
  const find = (label: string) =>
    panel.root
      .findAllByProps({ accessibilityLabel: label })
      .find(n => n.props.onPress)!;
  await press(find('Efficiency 2.29'));
  const chart = () => find('Efficiency by ride');
  expect(chart().props.accessibilityValue.text).toBe('20 Dec 2.29');
  await act(async () => {
    chart().props.onPress({ nativeEvent: { locationX: 30 } });
  });
  expect(chart().props.accessibilityValue.text).toBe('13 Dec 2.00');
  await act(async () => panel.unmount());
});

it('offers a new version from the calendar and from Settings', async () => {
  expect(texts()).toContainEqual(['Crank ', '1.9.0', ' is ready']);
  await press(button('Update Crank to 1.9.0')!);
  await press(
    app.root
      .findAllByProps({ accessibilityRole: 'tab' })
      .filter(p => p.props.onPress)[3],
  );
  expect(texts()).toContain('1.9.0 is ready to install');
  await press(button('Update')!);
  expect(mockInstall).toHaveBeenCalledTimes(2);
});

it('edits the current FTP in place and confirms the save on the button', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  let state = { plan: initial, version: 0, rides: [], rider: 'tester' };
  let fail = true;
  globalThis.fetch = jest.fn(async (url: any, options: any) => {
    if (String(url).endsWith('/ftp')) {
      if (fail) throw Error('Offline');
      const { ftp } = JSON.parse(options.body);
      state = { ...state, plan: { ...initial, ftp }, version: 1 };
    }
    return { ok: true, status: 200, json: async () => state } as any;
  }) as any;
  await press(
    app.root
      .findAllByProps({ accessibilityRole: 'tab' })
      .filter(p => p.props.onPress)[3],
  );
  const field = () => app.root.findByType(TextInput);
  const type = (v: string) => act(async () => field().props.onChangeText(v));
  expect(field().props.value).toBe(String(initial.ftp));
  expect(button('Save FTP')!.props.disabled).toBe(true);

  await type('20');
  await press(button('Save FTP')!);
  expect(texts()).toContain('Enter a value between 50 and 600 W.');
  expect(dismiss).not.toHaveBeenCalled();

  await type('251');
  expect(texts()).not.toContain('Enter a value between 50 and 600 W.');
  await press(button('Save FTP')!);
  expect(button('Saved')).toBeUndefined();
  expect(field().props.value).toBe('251');

  fail = false;
  await press(button('Save FTP')!);
  expect(dismiss).toHaveBeenCalled();
  expect(button('Saved')).toBeDefined();
  expect(field().props.value).toBe('251');

  await type('252');
  expect(button('Save FTP')!.props.disabled).toBe(false);
  expect(alert).not.toHaveBeenCalled();
});

it('connects and disconnects Wahoo from Settings', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let wahoo: string | undefined;
  const paths: string[] = [];
  globalThis.fetch = jest.fn(async (url: any) => {
    const path = String(url).replace('https://crank.test/', '');
    paths.push(path);
    if (path === 'wahoo/disconnect') wahoo = 'off';
    const body =
      path === 'wahoo/connect'
        ? { url: 'https://api.wahooligan.com/oauth/authorize?state=1' }
        : { plan: initial, version: 0, rides: [], rider: 'tester', wahoo };
    return { ok: true, status: 200, json: async () => body } as any;
  }) as any;
  const sync = () =>
    act(async () =>
      app.root
        .find(n => n.props.refreshControl)
        .props.refreshControl.props.onRefresh(),
    );
  await press(
    app.root
      .findAllByProps({ accessibilityRole: 'tab' })
      .filter(p => p.props.onPress)[3],
  );
  // Servers without a Wahoo app don't offer it.
  await sync();
  expect(texts()).not.toContain('Wahoo');
  wahoo = 'off';
  await sync();
  await press(button('Connect Wahoo')!);
  expect(open).toHaveBeenCalledWith(
    'https://api.wahooligan.com/oauth/authorize?state=1',
  );
  wahoo = 'on';
  await sync();
  await press(button('Disconnect Wahoo')!);
  const confirm = alert.mock.calls[0][2]![1];
  await act(async () => confirm.onPress!());
  expect(paths).toContain('wahoo/disconnect');
  expect(button('Connect Wahoo')).toBeDefined();
});

it('opens an outside ride without targets or power', async () => {
  const samples = Array.from({ length: 3725 }, (_, i) => [i, 0, 80, 130, 0, 0]);
  const ride = {
    id: 'wahoo-1',
    name: 'Lanes',
    started: Date.now(),
    ftp: 200,
    seconds: 3725,
    samples,
    status: 'Saved',
  };
  let panel!: ReactTestRenderer;
  await act(async () => {
    panel = create(
      <RideAnalysis
        ride={ride}
        rides={[ride]}
        fetchRide={async () => ride}
        cacheKey="outside"
        np={0}
        online
      />,
    );
  });
  const words = panel.root.findAllByType(Text).map(x => x.props.children);
  for (const word of ['Average target', 'Power', 'Efficiency', 'Work'])
    expect(words).not.toContain(word);
  expect(words).toContain('Average heart rate');
  await act(async () => panel.unmount());
});
