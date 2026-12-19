import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  StyleSheet,
  Alert,
  NativeModules,
  Platform,
  PermissionsAndroid,
  AppState,
  useWindowDimensions,
  StatusBar,
  RefreshControl,
  Switch,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Store from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import {
  CalendarDays,
  Layers,
  Settings2,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Bluetooth,
  ArrowLeft,
  SkipForward,
  RotateCcw,
  Plus,
  Minus,
  Zap,
  ArrowUpRight,
  CalendarPlus,
} from 'lucide-react-native';
import Chart from './Chart';
import { initial, stats, target, Workout, Plan, Session } from './training';
const bg = '#0b0d12',
  panel = '#15181f',
  muted = '#969fae',
  blue = '#74a8ff',
  edge = '#262b34',
  green = '#62deac',
  white = '#f5f7fd';
const css = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  card: {
    padding: 16,
    backgroundColor: panel,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: edge,
    gap: 13,
  },
  input: {
    color: white,
    backgroundColor: bg,
    padding: 14,
    borderRadius: 10,
    fontSize: 16,
  },
  line: { height: 1, backgroundColor: edge },
  grow: { flex: 1 },
  space: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
function T({ children, size = 14, c = white, b = false, style, lines }: any) {
  return (
    <Text
      numberOfLines={lines}
      style={[
        {
          fontSize: size,
          color: c,
          fontWeight: b ? '700' : '500',
          letterSpacing: size >= 24 ? -0.8 : 0,
          fontVariant: ['tabular-nums'],
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
const label = (s: string) => (
  <T size={11} b c={muted} style={{ letterSpacing: 1.15 }}>
    {s.toUpperCase()}
  </T>
);
function Btn({
  on,
  title,
  hint,
  icon: Icon,
  primary,
  small,
  danger,
  style,
}: any) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || title}
      onPress={on}
      style={({ pressed }) => [
        css.row,
        {
          paddingHorizontal: small ? 10 : 15,
          height: small ? 36 : 48,
          backgroundColor: primary ? '#2965f5' : '#222731',
          justifyContent: 'center',
          borderRadius: 11,
          opacity: pressed ? 0.6 : 1,
        },
        style,
      ]}
    >
      {Icon && <Icon size={18} color={white} />}
      {!!title && (
        <T b size={small ? 13 : 15} c={danger ? '#ff8e8e' : white}>
          {title}
        </T>
      )}
    </Pressable>
  );
}
const pad = (n: number) => String(n).padStart(2, '0');
const date = (d = new Date()) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
const parse = (s: string) => new Date(s + 'T12:00:00');
function add(s: string, n: number) {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return date(d);
}
const monday = (s: string) => add(s, -((parse(s).getDay() + 6) % 7));
const month = (s: string) =>
  parse(s).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const pretty = (s: string) =>
  parse(s).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
const clock = (n: number) => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
const mins = (n: number) => Math.round(n / 60) + ' min';
const call = async (op: string, data: any = {}) =>
  JSON.parse(await NativeModules.Ride.call(op, JSON.stringify(data)));
const android = Platform.OS === 'android';
async function permissions() {
  if (!android) return;
  const p = PermissionsAndroid.PERMISSIONS;
  const list =
    +Platform.Version >= 31
      ? [p.BLUETOOTH_CONNECT, p.BLUETOOTH_SCAN]
      : [p.ACCESS_FINE_LOCATION];
  const r = await PermissionsAndroid.requestMultiple(list);
  if (list.some(k => r[k] !== 'granted'))
    throw Error('Allow nearby devices in Android settings to start a ride.');
  if (+Platform.Version >= 33)
    await PermissionsAndroid.request(p.POST_NOTIFICATIONS);
}
const notify = (e: any) => Alert.alert('Crank', e.message ?? String(e));
const api = 'https://crank-training.velora-build.workers.dev';
async function request(path: string, data?: unknown, token?: string) {
  const key = await Keychain.getGenericPassword();
  const secret = token || (key && key.password);
  if (!secret) throw Error('Enter your pairing code in Settings first.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  const r = await fetch(api + '/' + path, {
    headers: {
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/json',
    },
    method: data ? 'POST' : 'GET',
    signal: controller.signal,
    body: data ? JSON.stringify(data) : undefined,
  }).finally(() => clearTimeout(timer));
  const value = await r.json();
  if (!r.ok) throw Error(value.error || 'Unable to reach Crank');
  return value;
}
function Player({ r }: { r: any }) {
  const { width, height } = useWindowDimensions(),
    compact = height < 510;
  const s = r.steps[r.index],
    n = r.steps[r.index + 1];
  const before = r.steps
    .slice(0, r.index)
    .reduce((a: number, i: any) => a + i.seconds, 0);
  const total = r.steps.reduce((a: number, i: any) => a + i.seconds, 0);
  const progress = before + r.at;
  const metric = (name: string, value: any, color = white) => (
    <View style={{ alignItems: 'center', flex: 1, gap: 4 }}>
      {label(name)}
      <T size={Math.min(width / 10, compact ? 36 : 60)} b c={color}>
        {value}
      </T>
    </View>
  );
  const act = (op: string) => () => call(op).catch(notify);
  const confirm = () =>
    Alert.alert('Finish ride?', 'Save the recording up to this point.', [
      { text: 'Keep riding' },
      { text: 'Finish', onPress: act('finish') },
    ]);
  return (
    <ScrollView
      contentContainerStyle={{
        padding: compact ? 10 : 20,
        gap: compact ? 8 : 23,
        flexGrow: 1,
        justifyContent: 'space-between',
      }}
    >
      <View style={css.space}>
        <T b size={16} lines={1} style={css.grow}>
          {r.name}
        </T>
        <T c={blue}>
          {r.sim ? 'SIM' : s.free ? 'FREE' : 'ERG'} · {clock(r.elapsed)}
        </T>
        <Btn title="End" small danger on={confirm} style={{ marginLeft: 12 }} />
      </View>
      <View style={css.row}>
        {metric('Power', r.power, '#ffdc72')}
        {metric('Target', r.target || '—', blue)}
        {metric('RPM', r.rpm || '—')}
        {metric('BPM', r.hr || '—', '#ff8d99')}
      </View>
      <View style={css.space}>
        <View style={css.grow}>
          <T c={blue} b>
            {r.notice ||
              (r.paused
                ? 'Paused'
                : 'Interval ' + (r.index + 1) + ' / ' + r.steps.length)}
            {s.cadence ? '   ·   ' + s.cadence.join('–') + ' rpm' : ''}
          </T>
          <T c={muted} lines={2}>
            {s.message || 'Keep a smooth cadence'}
          </T>
        </View>
        <T size={compact ? 29 : 42} b>
          {clock(s.seconds - r.at)}
        </T>
      </View>
      <View style={{ gap: 6 }}>
        <Chart
          w={r}
          f={r.ftp}
          height={compact ? 75 : Math.min(235, height * 0.22)}
          progress={progress}
          trace={r.trace}
        />
        <View style={css.space}>
          <T c={muted}>
            {n
              ? 'Next   ' +
                (n.free
                  ? 'Free ride'
                  : Math.round((target(n, r.ftp, 0) * r.percent) / 100) +
                    ' W') +
                '  ·  ' +
                clock(n.seconds)
              : 'Final interval'}
          </T>
          <T c={muted}>{clock(total - progress)} left</T>
        </View>
      </View>
      <View style={{ ...css.row, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Btn hint="Lower intensity" icon={Minus} on={act('minus')} />
        <T b>{r.percent}%</T>
        <Btn hint="Increase intensity" icon={Plus} on={act('plus')} />
        <Btn
          icon={r.paused ? Play : Pause}
          primary
          title={r.paused ? 'Resume' : 'Pause'}
          on={act('pause')}
        />
        <Btn hint="Restart interval" icon={RotateCcw} on={act('repeat')} />
        <Btn title="+1 min" on={act('extend')} />
        <Btn hint="Skip interval" icon={SkipForward} on={act('skip')} />
      </View>
    </ScrollView>
  );
}
function Home() {
  const { width } = useWindowDimensions(),
    wide = width > 700;
  const [tab, setTab] = useState(0),
    [day, setDay] = useState(date()),
    [full, setFull] = useState(wide);
  const [plan, setPlan] = useState<Plan>(initial),
    [version, setVersion] = useState(0),
    [rides, setRides] = useState<any[]>([]),
    [status, setStatus] = useState('Local'),
    [connected, setConnected] = useState(false);
  const [chosen, choose] = useState<Workout>(),
    [session, pick] = useState<Session>(),
    [page, setPage] = useState(''),
    [live, setLive] = useState<any>(),
    [summary, show] = useState<any>();
  const [ftp, setFtp] = useState(''),
    [code, setCode] = useState(''),
    [key, setKey] = useState(''),
    [devices, setDevices] = useState<any[]>([]),
    [scanning, scan] = useState(false),
    [opts, setOpts] = useState<any>({
      sim: false,
      mini: false,
      trainer: '',
      strap: '',
    });
  const [busy, setBusy] = useState(false),
    [move, setMove] = useState(false);
  const saving = useRef(false),
    refreshing = useRef(false);
  const options = (v: any) => {
    const o = { ...opts, ...v };
    setOpts(o);
    Store.setItem('devices', JSON.stringify(o));
  };
  function apply(data: any) {
    setPlan(data.plan);
    setVersion(data.version);
    setRides(data.rides);
    setConnected(data.connected);
  }
  async function refresh() {
    if (refreshing.current) return;
    refreshing.current = true;
    setBusy(true);
    try {
      const pending = (await Store.getAllKeys()).filter(k =>
        k.startsWith('ride:'),
      );
      const local = await Promise.all(
        pending.map(async id => JSON.parse((await Store.getItem(id))!)),
      );
      const k = await Keychain.getGenericPassword();
      if (k) {
        for (const item of local) {
          await request('ride', item);
          await Store.removeItem('ride:' + item.id);
        }
        const state = await request('state');
        apply(state);
        await Store.setItem('cache', JSON.stringify(state));
        setStatus('Synced');
      } else setStatus('Local');
    } catch {
      setStatus('Offline');
    } finally {
      const pending = (await Store.getAllKeys()).filter(k =>
        k.startsWith('ride:'),
      );
      const local = await Promise.all(
        pending.map(async id => JSON.parse((await Store.getItem(id))!)),
      );
      setRides(prev => [
        ...local.map(r => ({
          ...r,
          seconds: r.samples.length,
          status: 'On device',
        })),
        ...prev.filter(
          x => x.status !== 'On device' && !local.some(y => x.id === y.id),
        ),
      ]);
      refreshing.current = false;
      setBusy(false);
    }
  }
  function home(t = tab) {
    setTab(t);
    choose(undefined);
    pick(undefined);
    show(undefined);
    setPage('');
    setMove(false);
  }
  useEffect(() => {
    async function init() {
      const cache = await Store.getItem('cache');
      if (cache) apply(JSON.parse(cache));
      const local = await Store.getItem('localFtp');
      if (local && !cache) setPlan(p => ({ ...p, ftp: +local }));
      const o = await Store.getItem('devices');
      if (o) setOpts(JSON.parse(o));
      await refresh();
    }
    init().catch(notify);
    const sub = AppState.addEventListener('change', v => {
      if (v === 'active') refresh();
    });
    const sync = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, 60000);
    const poll = setInterval(async () => {
      if (saving.current) return;
      try {
        const r = await call('state');
        if (r.active) setLive(r);
        if (r.done && !saving.current) {
          saving.current = true;
          const ride = await call('result');
          if (ride.samples?.length) {
            await Store.setItem('ride:' + ride.id, JSON.stringify(ride));
            home(0);
            show(ride);
            setDay(date(new Date(ride.started)));
          }
          await call('clear');
          setLive(undefined);
          saving.current = false;
          refresh();
        }
      } catch (e) {
        if (saving.current) {
          notify(e);
          clearInterval(poll);
        }
      }
    }, 500);
    return () => {
      clearInterval(poll);
      clearInterval(sync);
      sub.remove();
    };
  }, []);
  async function pair() {
    try {
      const value = code.trim().toLowerCase();
      if (!value) throw Error('Enter your private pairing code.');
      await request('state', undefined, value);
      await Keychain.setGenericPassword('crank', value);
      setCode('');
      await refresh();
    } catch (e) {
      notify(e);
    }
  }
  async function change(c: any) {
    try {
      await request('plan', { version, changes: [c] });
      await refresh();
      home(0);
    } catch (e) {
      notify(e);
    }
  }
  async function start() {
    try {
      if (!opts.sim && !opts.trainer) {
        if (page === 'devices')
          throw Error('Select your trainer or turn on simulated ride.');
        setPage('devices');
        return;
      }
      await permissions();
      const started = Date.now();
      await call('start', {
        ...opts,
        steps: chosen!.steps,
        ftp: plan.ftp,
        name: chosen!.name,
        started,
        id: 'ride-' + started,
        session: session?.id,
      });
    } catch (e) {
      notify(e);
    }
  }
  async function discover() {
    try {
      await permissions();
      await call('scan');
      scan(true);
      let i = 0;
      const timer = setInterval(async () => {
        setDevices(await call('devices'));
        if (++i === 12) {
          clearInterval(timer);
          scan(false);
        }
      }, 1000);
    } catch (e) {
      notify(e);
    }
  }
  if (live) return <Player r={live} />;
  const f = plan.ftp;
  const open = (w: Workout, s?: Session) => {
    choose(w);
    pick(s);
    setPage('detail');
  };
  const card = (w: Workout, s?: Session) => {
    const m = stats(w, f);
    return (
      <Pressable
        key={s?.id || w.id}
        onPress={() => open(w, s)}
        style={css.card}
      >
        <View style={css.space}>
          <T size={19} b lines={1} style={css.grow}>
            {w.name}
          </T>
          <ArrowUpRight color={muted} size={19} />
        </View>
        <T c={muted}>
          {mins(m.seconds)} · {m.tss} TSS · {m.intensity} IF
        </T>
        <Chart w={w} f={f} height={76} />
      </Pressable>
    );
  };
  const done = (s: Session) => rides.some(r => r.session === s.id && !r.sim);
  const onDay = (d: string) =>
    plan.sessions.filter(s => s.date === d && !done(s));
  const ridden = (d: string) =>
    rides.filter(r => date(new Date(r.started)) === d);
  const week = monday(day);
  const beginning = full ? monday(day.slice(0, 8) + '01') : week;
  function shift(n: number) {
    if (!full) return setDay(add(day, n * 7));
    const d = parse(day);
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    setDay(date(d));
  }
  const calendar = (
    <View style={{ gap: 14 }}>
      <View style={css.space}>
        <T lines={1} style={{ flexShrink: 1 }} size={width < 395 ? 17 : 21} b>
          {month(day)}
        </T>
        <View style={css.row}>
          <Btn
            small
            hint="Previous period"
            icon={ChevronLeft}
            on={() => shift(-1)}
          />
          <Btn small title="Today" on={() => setDay(date())} />
          <Btn
            small
            hint="Next period"
            icon={ChevronRight}
            on={() => shift(1)}
          />
        </View>
      </View>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row' }}>
          {'MTWTFSS'.split('').map((d, i) => (
            <T
              key={i}
              size={11}
              c={muted}
              style={{ flex: 1, textAlign: 'center', marginBottom: 6 }}
            >
              {d}
            </T>
          ))}
        </View>
        {Array.from({ length: full ? 6 : 1 }, (_, j) => (
          <View key={j} style={{ flexDirection: 'row', gap: 3 }}>
            {Array.from({ length: 7 }, (_, i) => {
              const d = add(beginning, j * 7 + i),
                active = d === day,
                ss = onDay(d),
                rr = ridden(d),
                inside = d.slice(0, 7) === day.slice(0, 7);
              return (
                <Pressable
                  key={d}
                  onPress={() => setDay(d)}
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    gap: 6,
                    paddingVertical: 9,
                    backgroundColor: active ? '#285ee6' : panel,
                    borderRadius: 9,
                    opacity: !full || inside ? 1 : 0.42,
                    minHeight: full && wide ? 87 : 52,
                  }}
                >
                  <T c={!active && d === date() ? blue : white} b>
                    {parse(d).getDate()}
                  </T>
                  {full && wide ? (
                    <View style={{ width: '95%' }}>
                      {ss.slice(0, 1).map(s => (
                        <View key={s.id}>
                          <Chart w={s.workout} f={f} height={20} />
                          <T size={10} lines={1}>
                            {s.workout.name}
                          </T>
                        </View>
                      ))}
                      {rr.length > 0 && (
                        <T c={green} size={11} lines={1}>
                          ✓ {rr[0].name}
                        </T>
                      )}
                    </View>
                  ) : (
                    <View style={css.row}>
                      {[ss.length > 0, rr.length > 0].map((yes, k) =>
                        yes ? (
                          <View
                            key={k}
                            style={{
                              width: 5,
                              height: 5,
                              borderRadius: 5,
                              backgroundColor: k
                                ? green
                                : active
                                ? white
                                : blue,
                            }}
                          />
                        ) : null,
                      )}
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <Pressable style={{ alignSelf: 'center' }} onPress={() => setFull(!full)}>
        <T c={blue}>{full ? 'Show week' : 'Show month'}</T>
      </Pressable>
    </View>
  );
  const sessions = onDay(day),
    completed = ridden(day);
  const weekly = Array.from({ length: 7 }, (_, i) => add(week, i));
  const planned = weekly
    .flatMap(onDay)
    .reduce((n, s) => n + stats(s.workout, f).seconds, 0);
  const logged = weekly
    .flatMap(ridden)
    .filter(r => !r.sim)
    .reduce((n, r) => n + r.seconds, 0);
  const details = (
    <View style={{ gap: 14 }}>
      <View style={css.space}>
        <T size={19} b>
          {pretty(day)}
        </T>
        <Btn
          small
          icon={CalendarPlus}
          title="Plan"
          on={() => setPage('plan')}
        />
      </View>
      {sessions.map(s => card(s.workout, s))}
      {completed.map(r => (
        <Pressable
          key={r.id}
          style={css.card}
          onPress={async () => {
            try {
              show(r.samples ? r : await request('ride/' + r.id));
            } catch (e) {
              notify(e);
            }
          }}
        >
          <T c={green} b>
            ✓ {r.name}
          </T>
          <T c={muted}>
            {clock(r.seconds)} · {r.status}
          </T>
        </Pressable>
      ))}
      {!sessions.length && !completed.length && (
        <>
          <T c={muted}>No session planned. Ride from your library.</T>
          {card(plan.workouts[1] || plan.workouts[0])}
        </>
      )}
      <View style={css.card}>
        {label('Week of ' + pretty(week))}
        <View style={css.space}>
          <T b size={18}>
            {mins(logged)} ridden
          </T>
          <T c={muted}>{mins(planned)} remaining</T>
        </View>
        <View style={{ height: 5, backgroundColor: edge, borderRadius: 4 }}>
          <View
            style={{
              height: 5,
              width: ((100 * logged) / Math.max(1, logged + planned) +
                '%') as any,
              backgroundColor: green,
              borderRadius: 4,
            }}
          />
        </View>
      </View>
    </View>
  );
  const toggle = (name: string, k: string) => (
    <View style={css.space}>
      <T size={16}>{name}</T>
      <Switch
        value={opts[k]}
        trackColor={{ true: '#3566dc' }}
        onValueChange={v => {
          options({ [k]: v });
          if (k === 'mini' && v) call('overlay').catch(notify);
        }}
      />
    </View>
  );
  const deviceSettings = (
    <View style={css.card}>
      {toggle('Simulated ride', 'sim')}
      {android && toggle('Floating player', 'mini')}
      {label('Trainer · Bluetooth FTMS')}
      <T>{opts.trainerName || 'No trainer selected'}</T>
      {label('Heart rate')}
      <View style={css.space}>
        <T>{opts.strapName || 'Optional chest strap'}</T>
        {!!opts.strap && (
          <Btn
            small
            title="Forget"
            on={() => options({ strap: '', strapName: '' })}
          />
        )}
      </View>
      <Btn
        title={scanning ? 'Scanning…' : 'Find devices'}
        icon={Bluetooth}
        on={() => !scanning && discover()}
      />
      {devices.map(d => (
        <View key={d.id} style={{ gap: 8 }}>
          <T>{d.name}</T>
          <View style={css.row}>
            <Btn
              small
              title="Use as trainer"
              on={() =>
                options({ trainer: d.id, trainerName: d.name, sim: false })
              }
            />
            <Btn
              small
              title="Use as HR"
              on={() => options({ strap: d.id, strapName: d.name })}
            />
          </View>
        </View>
      ))}
      {chosen && <Btn primary icon={Play} title="Start ride" on={start} />}
    </View>
  );
  const back = () =>
    page === 'devices' && chosen ? setPage('detail') : home();
  const header = page || summary;
  let body: React.ReactNode;
  if (summary) {
    const rows: number[][] = summary.samples;
    const avg = (i: number) =>
      Math.round(rows.reduce((n, s) => n + s[i], 0) / rows.length);
    let total = 0,
      p4 = 0;
    rows.forEach((s, i) => {
      total += s[1] - (i >= 30 ? rows[i - 30][1] : 0);
      p4 += (total / Math.min(30, i + 1)) ** 4;
    });
    const np = (p4 / rows.length) ** 0.25;
    const record = rides.find(r => r.id === summary.id);
    body = (
      <>
        <T size={24} b>
          {summary.name}
        </T>
        <T c={green}>
          {clock(rows.length)} · {record?.status || 'Saved locally'}
        </T>
        <View style={css.card}>
          <Chart
            w={{ id: '', name: '', steps: [] }}
            samples={rows}
            f={summary.ftp}
            height={165}
          />
          <T c={muted}>Yellow Actual power Blue Target</T>
          {['Power', 'Cadence', 'Heart rate', 'Target'].map((a, i) => (
            <View key={a} style={css.space}>
              <T c={muted}>{a}</T>
              <T b>
                {avg(i + 1)} {['W', 'rpm', 'bpm', 'W'][i]}
              </T>
            </View>
          ))}
          <View style={css.space}>
            <T c={muted}>Normalised power</T>
            <T b>{Math.round(np)} W</T>
          </View>
          <View style={css.space}>
            <T c={muted}>Training stress</T>
            <T b>
              {Math.round((rows.length * (np / summary.ftp) ** 2) / 36)} TSS
            </T>
          </View>
          <T c={muted}>FTP at start {summary.ftp} W</T>
        </View>
        {connected &&
          record &&
          !['Simulation', 'Synced'].includes(record.status) && (
            <Btn
              title="Retry sync"
              on={() =>
                request('retry', { id: summary.id }).then(refresh).catch(notify)
              }
            />
          )}
        <Btn primary title="Done" on={() => home(0)} />
      </>
    );
  } else if (page === 'devices') body = deviceSettings;
  else if (page === 'plan')
    body = (
      <>
        <T c={blue}>{pretty(day)}</T>
        {plan.workouts.map(w => (
          <Pressable
            key={w.id}
            style={css.card}
            onPress={() =>
              change({ action: 'schedule', workout: w.id, date: day })
            }
          >
            <View style={css.space}>
              <T size={17} b>
                {w.name}
              </T>
              <Plus color={blue} />
            </View>
            <Chart w={w} f={f} height={54} />
          </Pressable>
        ))}
      </>
    );
  else if (chosen) {
    const m = stats(chosen, f);
    body = (
      <>
        <T b size={26}>
          {chosen.name}
        </T>
        <T c={muted}>
          {mins(m.seconds)} · {m.tss} TSS · {m.intensity} IF · {f} W FTP
        </T>
        <Chart w={chosen} f={f} height={146} />
        <Btn
          title={opts.sim ? 'Start simulation' : 'Start ride'}
          primary
          icon={Play}
          on={start}
        />
        <Btn
          title={opts.sim ? 'Simulator' : opts.trainerName || 'Connect trainer'}
          icon={Bluetooth}
          on={() => setPage('devices')}
        />
        {session ? (
          <View style={css.row}>
            <Btn title="Reschedule" on={() => setMove(!move)} />
            <Btn
              danger
              title="Remove"
              on={() => change({ action: 'remove', session: session.id })}
            />
          </View>
        ) : (
          <Btn title="Schedule" icon={CalendarPlus} on={() => setMove(!move)} />
        )}
        {move && (
          <>
            {calendar}
            <Btn
              primary
              title={'Plan for ' + pretty(day)}
              on={() =>
                change(
                  session
                    ? { action: 'move', session: session.id, date: day }
                    : { action: 'schedule', workout: chosen.id, date: day },
                )
              }
            />
          </>
        )}
        {label('Intervals')}
        {chosen.steps.map((s, i) => (
          <View key={i} style={css.space}>
            <T c={muted}>
              {pad(i + 1)} {clock(s.seconds)}
            </T>
            <T>
              {s.free
                ? 'Free ride'
                : s.ramp
                ? s.ramp.join(' → ') + '%'
                : s.ftp
                ? s.ftp + '% FTP'
                : s.watts + ' W'}
            </T>
            <T b c={blue}>
              {target(s, f, 0)} W
            </T>
          </View>
        ))}
      </>
    );
  } else if (tab === 0)
    body = (
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 22 }}>
        <View style={wide ? { flex: 1.7 } : undefined}>{calendar}</View>
        <View style={wide ? { flex: 1 } : undefined}>{details}</View>
      </View>
    );
  else if (tab === 1)
    body = (
      <>
        {label(plan.workouts.length + ' saved workouts')}
        {plan.workouts.map(w => card(w))}
      </>
    );
  else
    body = (
      <>
        <View style={css.card}>
          {label('Functional threshold power · watts')}
          <View style={css.row}>
            <TextInput
              style={[css.input, css.grow]}
              placeholder={String(f)}
              placeholderTextColor={white}
              keyboardType="number-pad"
              value={ftp}
              onChangeText={setFtp}
            />
            <Btn
              title="Save FTP"
              on={async () => {
                try {
                  if (!Number.isInteger(+ftp) || +ftp < 50 || +ftp > 600)
                    throw Error('Choose 50–600 W');
                  if (await Keychain.getGenericPassword()) {
                    await request('ftp', { ftp: +ftp, version });
                    await refresh();
                  } else {
                    await Store.setItem('localFtp', ftp);
                    setPlan({ ...plan, ftp: +ftp });
                  }
                  setFtp('');
                  Alert.alert('FTP saved');
                } catch (e) {
                  notify(e);
                }
              }}
            />
          </View>
        </View>
        {deviceSettings}
        <View style={css.card}>
          {label('Crank cloud · ' + status)}
          <TextInput
            style={css.input}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            value={code}
            placeholderTextColor={muted}
            onChangeText={setCode}
            placeholder="Private pairing code"
          />
          <Btn title="Pair this device" on={pair} />
          <T c={muted}>
            Pair to sync your calendar and MCP library. Your cloud FTP will
            replace local FTP.
          </T>
        </View>
        <View style={css.card}>
          {label(
            'Intervals.icu · ' + (connected ? 'Connected' : 'Not connected'),
          )}
          <TextInput
            secureTextEntry
            style={css.input}
            value={key}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setKey}
            placeholderTextColor={muted}
            placeholder="Intervals.icu API key"
          />
          <Btn
            title={connected && !key ? 'Disconnect' : 'Connect Intervals.icu'}
            on={async () => {
              try {
                if (!connected && !key) return;
                await request('intervals', { key });
                setKey('');
                await refresh();
              } catch (e) {
                notify(e);
              }
            }}
          />
          <T c={muted}>
            Connecting uploads saved indoor rides and future rides. Simulations
            stay in Crank.
          </T>
        </View>
      </>
    );
  return (
    <View style={css.grow}>
      <View style={[css.space, { paddingHorizontal: 19, paddingVertical: 14 }]}>
        <View style={css.row}>
          {header ? (
            <Pressable hitSlop={10} onPress={back}>
              <ArrowLeft size={24} color={white} />
            </Pressable>
          ) : (
            <View
              style={{
                padding: 6,
                backgroundColor: '#2e67f5',
                borderRadius: 10,
              }}
            >
              <Zap color="white" fill="white" size={19} />
            </View>
          )}
          <T size={23} b>
            {summary
              ? 'Ride summary'
              : page === 'detail'
              ? 'Workout'
              : page === 'plan'
              ? 'Plan a ride'
              : page === 'devices'
              ? 'Devices'
              : ['Calendar', 'Library', 'Settings'][tab]}
          </T>
        </View>
        <Pressable style={css.row} onPress={() => home(2)}>
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: status === 'Synced' ? green : muted,
            }}
          />
          <T size={12} c={muted}>
            {status}
          </T>
        </Pressable>
      </View>
      <ScrollView
        key={summary ? 'summary' : page || tab}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={busy}
            onRefresh={refresh}
            tintColor={blue}
          />
        }
        contentContainerStyle={{
          padding: 18,
          gap: 17,
          maxWidth: wide && !header && tab === 0 ? 1300 : 680,
          width: '100%',
          alignSelf: 'center',
          paddingBottom: 45,
        }}
      >
        {body}
      </ScrollView>
      <View
        style={[
          css.space,
          {
            backgroundColor: '#10131a',
            borderTopWidth: 1,
            borderColor: edge,
            paddingTop: 12,
            paddingBottom: 10,
          },
        ]}
      >
        {[CalendarDays, Layers, Settings2].map((Icon, i) => (
          <Pressable
            key={i}
            onPress={() => home(i)}
            style={{ alignItems: 'center', gap: 5, flex: 1 }}
          >
            <Icon color={tab === i ? blue : muted} size={21} />
            <T size={12} c={tab === i ? blue : muted}>
              {['Calendar', 'Library', 'Settings'][i]}
            </T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor={bg} />
      <SafeAreaView style={{ backgroundColor: bg, flex: 1 }}>
        <Home />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
