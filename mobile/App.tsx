import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from 'react';
import {
  View,
  StyleSheet,
  TextInput,
  ScrollView,
  Pressable,
  Alert,
  NativeModules,
  BackHandler,
  Platform,
  PermissionsAndroid,
  AppState,
  useWindowDimensions,
  StatusBar,
  RefreshControl,
  Switch,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import Store from '@react-native-async-storage/async-storage';
import { Welcome } from './Welcome';
import { Setup, isStage, Stage } from './Setup';
import { Account, nativeAuth, SignInRequired, recordingKey } from './account';
import {
  PictureInPicture2,
  CalendarDays,
  Layers,
  Settings2,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Bluetooth,
  Check,
  ArrowLeft,
  SkipForward,
  RotateCcw,
  Plus,
  Minus,
  CalendarPlus,
} from 'lucide-react-native';
import Chart from './Chart';
import { initial, stats, target, Workout, Plan, Session } from './training';
import {
  bg,
  panel,
  muted,
  blue,
  edge,
  green,
  white,
  lime,
  primary as accent,
  ink,
  raised,
  danger as red,
  text,
  css,
  T,
  label,
  Poster,
  Logo,
  mark,
  identity,
} from './Edition';
import Svg, { Path } from 'react-native-svg';
import {
  ChevronDown,
  ChevronUp,
  CloudCheck,
  Smartphone,
} from 'lucide-react-native';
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
      hitSlop={small ? 5 : 1}
      style={({ pressed }) => [
        css.row,
        {
          paddingHorizontal: small ? 12 : 16,
          height: small ? 35 : primary ? 55 : 48,
          backgroundColor: primary ? accent : !title ? 'transparent' : raised,
          borderWidth: primary || !title ? 0 : StyleSheet.hairlineWidth,
          borderColor: '#ffffff1f',
          justifyContent: 'center',
          borderRadius: primary ? 15 : small ? 11 : 12,
          opacity: pressed ? 0.74 : 1,
          transform: [{ scale: pressed ? 0.983 : 1 }],
        },
        style,
      ]}
    >
      {Icon && (
        <Icon
          size={small ? 16 : 18}
          strokeWidth={primary ? 2.1 : 1.75}
          fill={primary ? ink : 'none'}
          color={primary ? ink : text}
        />
      )}
      {!!title && (
        <T
          b
          size={small ? 13 : primary ? 16 : 15}
          c={danger ? red : primary ? ink : white}
          style={
            primary
              ? { fontFamily: 'Manrope-Bold', letterSpacing: -0.24 }
              : undefined
          }
        >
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
const mins = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm';
};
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
function Player({
  r,
  allowed,
  setMini,
}: {
  r: any;
  allowed: boolean;
  setMini: (enabled: boolean) => void;
}) {
  const miniReady = r.mini && allowed && !r.overlayFailed;
  const showMini = () =>
    Alert.alert(
      'Floating player',
      r.overlayFailed
        ? 'Android couldn’t open the player. Retry and switch apps again.'
        : miniReady
        ? 'The player appears when you leave Crank.'
        : allowed
        ? 'Show power, time and ride controls over other apps.'
        : 'Choose Crank in Android settings and allow display over other apps. Then return to your ride.',
      [
        { text: 'Cancel', style: 'cancel' },
        ...(!miniReady
          ? [
              {
                text: !allowed
                  ? 'Open settings'
                  : r.overlayFailed
                  ? 'Retry'
                  : 'Turn on',
                onPress: () => setMini(true),
              },
            ]
          : []),
        ...(r.mini
          ? [{ text: 'Turn off', onPress: () => setMini(false) }]
          : []),
      ],
    );

  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const available = height - insets.top - insets.bottom;
  const horizontal = width > height,
    small = horizontal && available < 520;
  const waiting = r.trainerReady === false;
  const showTrainer = () =>
    Alert.alert(
      'Trainer details',
      r.trainerDetails || r.notice || 'Connecting…',
    );
  const s = r.steps[r.index],
    n = r.steps[r.index + 1];
  const before = r.steps
    .slice(0, r.index)
    .reduce((a: number, i: any) => a + i.seconds, 0);
  const total = r.steps.reduce((a: number, i: any) => a + i.seconds, 0);
  const progress = before + r.at;
  const act = (op: string) => () => call(op).catch(notify);
  const confirm = () =>
    Alert.alert('Finish ride?', 'Save the recording up to this point.', [
      { text: 'Keep riding' },
      { text: 'Finish', onPress: act('finish') },
    ]);
  const big = horizontal
    ? Math.min(
        (width - insets.left - insets.right) * 0.105,
        available * 0.18,
        160,
      )
    : Math.min((width - 55) * 0.252, height * 0.113);
  function stat(
    name: string,
    val: string | number,
    unit: string,
    tint = white,
    size = small
      ? 32
      : horizontal
      ? Math.min(54, width * 0.052)
      : Math.min(42, (width - 100) * 0.129),
  ) {
    return (
      <View style={{ gap: small ? 1 : 5, flex: 1 }}>
        <T
          b
          size={small || width < 365 ? 10 : 11}
          c={muted}
          lines={1}
          style={{ letterSpacing: 0.92 }}
        >
          {name.toUpperCase()}
        </T>
        <View style={{ ...css.row, gap: 4, alignItems: 'baseline' }}>
          <T
            display
            strong={name === 'Power'}
            lines={1}
            c={tint}
            size={unit && Number(val) >= 1000 ? size * 0.74 : size}
            style={{
              flexShrink: 1,
              lineHeight:
                ((unit === 'W' && name === 'Power') || !unit ? big : size) *
                1.07,
              paddingRight: 1,
              letterSpacing: -size * 0.023,
            }}
            fixed
          >
            {val}
          </T>
          {!!unit && (
            <T c={muted} size={width < 380 ? 11 : 13} b>
              {unit}
            </T>
          )}
        </View>
      </View>
    );
  }
  const time = stat(
    'Interval left',
    clock(Math.max(0, s.seconds - r.at)),
    '',
    white,
    Math.min(big * 0.89, (width - 54) * 0.21) *
      (s.seconds - r.at >= 6000 ? 0.8 : 1),
  );
  const delta = Math.max(
    0,
    Math.min(1, 0.5 + (r.power - r.target) / Math.max(60, r.target * 0.4)),
  );
  const aux = (
    <View
      style={[
        css.row,
        {
          flex: horizontal ? 1.12 : undefined,
          backgroundColor: horizontal ? undefined : panel,
          borderRadius: 14,
          borderWidth: horizontal ? 0 : StyleSheet.hairlineWidth,
          borderColor: edge,
          paddingHorizontal: horizontal ? 0 : width < 365 ? 10 : 16,
          paddingVertical: horizontal ? 0 : 13,
          gap: horizontal ? 20 : width < 365 ? 8 : 14,
        },
      ]}
    >
      {stat('Target', r.target || '—', 'W', blue)}
      {stat('Cadence', r.rpm || '—', 'rpm')}
      {stat('Heart rate', r.hr || '—', 'bpm')}
    </View>
  );
  const padding = small ? 14 : width > 980 ? 44 : 20;
  const rowWidth = Math.min(
    580,
    (width - insets.left - insets.right - 2 * padding) *
      (horizontal ? 0.65 : 1),
  );
  const stacked = rowWidth < 316;
  const actionWidth = stacked
    ? (rowWidth - 12) / 3
    : (rowWidth - 48 - 18 - 10) / 5;
  const actionHeight = small ? 48 : 56;
  const cue = r.notice || (r.paused ? 'Ready when you are' : s.message);
  const cadence = !r.notice && !r.paused && s.cadence;
  const control = (op: string, Icon: any, hint: string, intensity = false) => (
    <Pressable
      accessibilityLabel={hint}
      accessibilityRole="button"
      onPress={act(op)}
      style={({ pressed }) => ({
        width:
          intensity && stacked
            ? (rowWidth - 48) / 2
            : actionWidth + (op === 'extend' && !stacked ? 10 : 0),
        height: actionHeight,
        backgroundColor: pressed ? raised : intensity ? 'transparent' : panel,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      {Icon ? (
        <Icon strokeWidth={2} color={white} size={24} />
      ) : (
        <T b c={white} size={15} lines={1} fixed>
          +1 min
        </T>
      )}
    </Pressable>
  );
  return (
    <ScrollView
      bounces={false}
      contentContainerStyle={{
        paddingHorizontal: padding,
        paddingVertical: small ? 4 : available < 735 ? 10 : 16,
        gap: small ? 5 : available < 735 ? 9 : 14,
        flexGrow: 1,
        justifyContent: 'space-between',
      }}
    >
      <View style={css.space}>
        <View style={[css.row, css.grow]}>
          <Svg width={24} height={20} viewBox="0 0 45 33">
            <Path d={mark} fill={blue} />
          </Svg>
          <T size={16} b lines={1} style={{ flexShrink: 1 }}>
            {r.name}
          </T>
          {r.trainerDetails ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Trainer details"
              style={{ ...css.row, gap: 3 }}
              hitSlop={8}
              onPress={showTrainer}
            >
              <Bluetooth size={15} color={blue} />
              {label(waiting ? 'Setup' : s.free ? 'Free' : 'ERG', blue)}
            </Pressable>
          ) : (
            label(r.sim ? 'Sim' : s.free ? 'Free' : 'ERG', blue)
          )}
        </View>
        {android && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Floating player"
            hitSlop={8}
            onPress={showMini}
            style={{ paddingHorizontal: 12, paddingVertical: 5 }}
          >
            <PictureInPicture2
              size={21}
              color={miniReady ? blue : r.mini ? red : muted}
            />
          </Pressable>
        )}
        <Pressable
          hitSlop={9}
          onPress={confirm}
          style={{ paddingVertical: small ? 4 : 7, paddingLeft: 10 }}
        >
          <T b c={text}>
            End
          </T>
        </Pressable>
      </View>
      <View style={{ ...css.row, gap: 4 }}>
        {r.steps.length > 26 ? (
          <View style={{ height: 4, backgroundColor: edge, flex: 1 }}>
            <View
              style={{
                height: 4,
                backgroundColor: lime,
                width: ((progress / total) * 100 + '%') as any,
              }}
            />
          </View>
        ) : (
          r.steps.map((step: any, i: number) => (
            <View
              key={i}
              style={{
                flex: step.seconds,
                backgroundColor: i < r.index ? '#7494be' : edge,
                height: 4,
                borderRadius: 1,
              }}
            >
              {r.index === i && (
                <View
                  style={{
                    height: 4,
                    backgroundColor: lime,
                    width: ((100 * r.at) / step.seconds + '%') as any,
                  }}
                />
              )}
            </View>
          ))
        )}
      </View>
      <View
        style={{ ...css.row, alignItems: 'center', gap: horizontal ? 24 : 10 }}
      >
        <View style={{ flex: 1.09 }}>
          <View style={[css.row, { alignItems: 'flex-start' }]}>
            {stat('Power', r.power, 'W', lime, big)}
            {time}
          </View>
          {!small && (
            <View
              style={{
                opacity: r.target ? 1 : 0,
                marginTop: 9,
                height: 20,
                justifyContent: 'center',
              }}
            >
              <View style={css.space}>
                {Array.from({ length: 41 }, (_, k) => (
                  <View
                    key={k}
                    style={{
                      backgroundColor:
                        k === 20
                          ? white
                          : k >= 16 && k <= 24
                          ? '#7194c9'
                          : '#505965',
                      height: k === 20 ? 17 : k % 5 === 0 ? 11 : 5,
                      width: k === 20 ? 2 : 1,
                    }}
                  />
                ))}
              </View>
              <View
                style={{
                  position: 'absolute',
                  left: (delta * 100 + '%') as any,
                  marginLeft: -3,
                  backgroundColor: lime,
                  width: 5,
                  height: 17,
                  borderRadius: 4,
                }}
              />
            </View>
          )}
        </View>
        {horizontal && aux}
      </View>
      {!horizontal && aux}
      <View style={{ gap: small ? 1 : 5 }}>
        <View style={css.space}>
          {label(
            waiting
              ? 'Connecting'
              : r.paused
              ? 'Paused'
              : 'Interval  ' + (r.index + 1) + ' / ' + r.steps.length,
            blue,
          )}
          <T size={12} c={muted}>
            {clock(r.elapsed)} elapsed
          </T>
        </View>
        {!!cue && (
          <T b size={small ? 14 : 17} lines={2}>
            {cue}
          </T>
        )}
        {!!cadence && (
          <T size={small ? 12 : 14} c={muted}>
            Aim for {cadence.join('–')} rpm
          </T>
        )}
      </View>
      <View style={{ gap: 7 }}>
        <Chart
          w={r}
          f={r.ftp}
          height={
            small
              ? Math.max(46, available - 293)
              : Math.min(
                  300,
                  horizontal
                    ? available * 0.28
                    : Math.max(76, Math.min(available * 0.18, available - 595)),
                )
          }
          progress={r.elapsed}
          edits={r.edits}
          trace={r.trace}
        />
        <View style={css.space}>
          <T size={13} c={muted}>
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
          <T size={13} c={muted}>
            {clock(total - progress)} left
          </T>
        </View>
      </View>
      <View
        style={{
          flexDirection: horizontal ? 'row' : 'column',
          gap: small ? 10 : 12,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            ...css.space,
            width: rowWidth,
            flexWrap: 'wrap',
            rowGap: 6,
          }}
        >
          <View
            style={{
              ...css.row,
              gap: 0,
              borderRadius: 13,
              backgroundColor: panel,
            }}
          >
            {control('minus', Minus, 'Lower intensity', true)}
            <T
              b
              size={16}
              fixed
              lines={1}
              style={{ width: 48, textAlign: 'center' }}
            >
              {r.percent}%
            </T>
            {control('plus', Plus, 'Raise intensity', true)}
          </View>
          {control('repeat', RotateCcw, 'Restart interval')}
          {control('extend', null, 'Add one minute')}
          {control('skip', SkipForward, 'Skip interval')}
        </View>
        <Btn
          icon={waiting ? Bluetooth : r.paused ? Play : Pause}
          primary
          title={
            waiting
              ? 'Trainer details'
              : r.paused
              ? 'Resume ride'
              : 'Pause ride'
          }
          on={waiting ? showTrainer : act('pause')}
          style={{
            width: horizontal ? '30%' : '100%',
            height: actionHeight,
            maxWidth: horizontal ? 330 : 580,
          }}
        />
      </View>
    </ScrollView>
  );
}
type Connection = { id: string; host: string; created: number };
function Home({
  account,
  login,
  logout,
}: {
  account: Account;
  login: (native: boolean) => Promise<void>;
  logout: () => void;
}) {
  const request = useMemo(() => account.request.bind(account), [account]);
  const cacheKey = account.key('cache'),
    devicesKey = account.key('devices'),
    pendingPrefix = account.key('ride:');
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [gate, gateTo] = useState<'link' | 'login' | Stage | 'done'>();
  const tourKey = account.key('tour');
  async function moveSetup(step: Stage | 'done') {
    await Store.setItem(tourKey, step);
    gateTo(step);
  }
  function showLogin() {
    if (!account.legacy && !nativeAuth?.enabled) login(false).catch(notify);
    else gateTo(account.legacy ? 'link' : 'login');
  }
  const [loaded, setLoaded] = useState(false);

  const { width } = useWindowDimensions(),
    wide = width > 700,
    splitCalendar = width >= 1000;
  const [tab, setTab] = useState(0),
    [day, setDay] = useState(date()),
    [full, setFull] = useState(wide);
  const [plan, setPlan] = useState<Plan>(initial),
    [version, setVersion] = useState(0),
    [rides, setRides] = useState<any[]>([]),
    [status, setStatus] = useState('Syncing'),
    [connected, setConnected] = useState(false);
  const [chosen, choose] = useState<Workout>(),
    [session, pick] = useState<Session>(),
    [page, setPage] = useState(''),
    [live, setLive] = useState<any>(),
    [summary, show] = useState<any>();
  const [ftp, setFtp] = useState(''),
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
  const [overlayAllowed, setOverlayAllowed] = useState(false);
  function checkOverlay() {
    if (android)
      call('overlayState')
        .then(r => setOverlayAllowed(!!r.allowed))
        .catch(() => setOverlayAllowed(false));
  }
  async function setMini(enabled: boolean) {
    try {
      await call('setOverlay', { enabled });
      options({ mini: enabled });
      if (enabled) await call('overlay');
      checkOverlay();
    } catch (error) {
      notify(error);
    }
  }
  const saving = useRef(false),
    refreshing = useRef(false);
  const options = async (v: any) => {
    const o = { ...opts, ...v };
    setOpts(o);
    await Store.setItem(devicesKey, JSON.stringify(o));
  };
  function apply(data: any) {
    setPlan(data.plan);
    setVersion(data.version);
    setRides(data.rides);
    setConnected(data.connected);
  }
  const refresh = useCallback(
    async function refresh() {
      if (refreshing.current) return;
      refreshing.current = true;
      setBusy(true);
      try {
        const pending = (await Store.getAllKeys()).filter(k =>
          k.startsWith(pendingPrefix),
        );
        const local = await Promise.all(
          pending.map(async id => JSON.parse((await Store.getItem(id))!)),
        );

        for (const item of local) {
          await request('ride', item);
          await Store.removeItem(pendingPrefix + item.id);
        }
        const state = await request('state');
        apply(state);
        await Store.setItem(cacheKey, JSON.stringify(state));
        setStatus('Synced');
        setLoaded(true);
      } catch (error) {
        setStatus(
          error instanceof SignInRequired ? 'Sign in again' : 'Offline',
        );
      } finally {
        const pending = (await Store.getAllKeys()).filter(k =>
          k.startsWith(pendingPrefix),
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
    },
    [cacheKey, pendingPrefix, request],
  );
  const home = useCallback((t: number) => {
    setTab(t);
    choose(undefined);
    pick(undefined);
    show(undefined);
    setPage('');
    setMove(false);
  }, []);
  useEffect(() => {
    async function init() {
      const step = await Store.getItem(tourKey);
      const cache = await Store.getItem(cacheKey);
      if (cache) {
        apply(JSON.parse(cache));
        setLoaded(true);
      }
      const o = await Store.getItem(devicesKey);
      if (o) setOpts(JSON.parse(o));
      gateTo(
        account.legacy && step !== 'done'
          ? 'link'
          : isStage(step)
          ? step
          : 'done',
      );
      await refresh();
    }
    checkOverlay();
    init().catch(notify);
    const sub = AppState.addEventListener('change', v => {
      if (v === 'active') {
        checkOverlay();
        refresh();
      }
    });
    const sync = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, 60000);
    let trace: number[] = [];
    let polling = false;
    const poll = setInterval(async () => {
      if (saving.current || polling) return;
      polling = true;
      try {
        const r = await call('state', { traceFrom: trace.length });
        if (r.active) {
          if (r.trace?.length) trace = trace.concat(r.trace);
          setLive({ ...r, trace });
        } else trace = [];
        if (r.done && !saving.current) {
          saving.current = true;
          const ride = await call('result');
          if (ride.samples?.length) {
            const key = recordingKey(ride);
            await Store.setItem(key, JSON.stringify(ride));
            if (key === pendingPrefix + ride.id) {
              home(0);
              show(ride);
              setDay(date(new Date(ride.started)));
            }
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
      } finally {
        polling = false;
      }
    }, 500);
    return () => {
      clearInterval(poll);
      clearInterval(sync);
      sub.remove();
    };
  }, [
    cacheKey,
    pendingPrefix,
    devicesKey,
    tourKey,
    account.legacy,
    refresh,
    home,
  ]);
  async function loadConnections() {
    try {
      setConnections(await request('connections'));
    } catch (error) {
      notify(error);
    }
  }
  function signOut() {
    Alert.alert(
      'Sign out of Crank?',
      'Unsent rides stay on this device until you sign back in to this account.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', onPress: logout },
      ],
    );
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
        owner: account.prefix,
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
  const scanTimer = useRef<ReturnType<typeof setInterval> | undefined>(
    undefined,
  );
  useEffect(
    () => () => {
      if (scanTimer.current !== undefined) clearInterval(scanTimer.current);
    },
    [],
  );
  async function discover() {
    try {
      await permissions();
      await call('scan');
      if (scanTimer.current !== undefined) clearInterval(scanTimer.current);
      setDevices([]);
      scan(true);
      let i = 0;
      scanTimer.current = setInterval(async () => {
        try {
          setDevices(await call('devices'));
        } catch (e) {
          notify(e);
          i = 12;
        }
        if (++i >= 12) {
          if (scanTimer.current !== undefined) clearInterval(scanTimer.current);
          scan(false);
        }
      }, 1000);
    } catch (e) {
      notify(e);
    }
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (live) return false;
      if (move) setMove(false);
      else if (page === 'devices' && chosen) setPage('detail');
      else if (page || summary) home(tab);
      else if (tab !== 0) home(0);
      else return false;
      return true;
    });
    return () => sub.remove();
  }, [page, summary, tab, live, chosen, move, home]);
  if (live)
    return <Player r={live} allowed={overlayAllowed} setMini={setMini} />;
  if (gate === 'login' || (loaded && gate === 'link'))
    return (
      <Welcome
        stats={
          gate === 'link'
            ? {
                ftp: plan.ftp,
                workouts: plan.workouts.length,
                rides: rides.filter(r => !r.sim).length,
              }
            : undefined
        }
        reauth={gate === 'login'}
        finish={login}
        later={() => moveSetup('done').catch(notify)}
      />
    );
  if (!loaded || !gate)
    return (
      <View
        style={{ ...css.grow, padding: 26, justifyContent: 'center', gap: 18 }}
      >
        <Logo />
        <T b size={22}>
          {busy ? 'Loading your calendar…' : 'Connect to load your workouts'}
        </T>
        {!busy && (
          <>
            <Btn
              title={status === 'Sign in again' ? 'Sign in' : 'Try again'}
              on={status === 'Sign in again' ? showLogin : refresh}
            />
            {!account.legacy && <Btn title="Sign out" on={signOut} />}
          </>
        )}
      </View>
    );
  if (isStage(gate))
    return (
      <Setup
        key={gate}
        step={gate}
        move={moveSetup}
        ftp={plan.ftp}
        save={async data => {
          if ('ftp' in data) await request('ftp', { ftp: data.ftp, version });
          else await request('intervals', data);
          await refresh();
        }}
        scan={discover}
        scanning={scanning}
        devices={devices}
        opts={opts}
        connected={connected}
        select={(role, d) =>
          options({
            [role]: d.id,
            [role + 'Name']: d.name,
            ...(role === 'trainer' ? { sim: false } : {}),
          })
        }
      />
    );
  const f = plan.ftp;
  const open = (w: Workout, s?: Session) => {
    choose(w);
    pick(s);
    setPage('detail');
  };
  const card = (w: Workout, s?: Session, large = false) => (
    <Poster
      key={s?.id || w.id}
      w={w}
      f={f}
      large={large}
      on={() => open(w, s)}
    />
  );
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
        <T
          lines={1}
          display={false}
          style={{ flexShrink: 1 }}
          size={width < 380 ? 17 : 21}
          b
        >
          {month(day)}
        </T>
        <View style={{ ...css.row, gap: 0 }}>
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
                    paddingVertical: 7,
                    backgroundColor: active
                      ? accent
                      : full
                      ? panel
                      : 'transparent',
                    borderRadius: full ? 8 : 14,
                    opacity: !full || inside ? 1 : 0.42,
                    minHeight: full && wide ? 88 : 47,
                  }}
                >
                  <T c={active ? ink : d === date() ? blue : white} size={15} b>
                    {parse(d).getDate()}
                  </T>
                  {full && wide ? (
                    <View style={{ width: '95%' }}>
                      {ss.slice(0, 1).map(s => (
                        <View key={s.id}>
                          <Chart
                            mini
                            accent={active ? ink : identity(s.workout, f).color}
                            w={s.workout}
                            f={f}
                            height={25}
                          />
                          <T size={10} c={active ? ink : text} lines={1}>
                            {s.workout.name}
                          </T>
                        </View>
                      ))}
                      {rr.length > 0 && (
                        <T c={active ? ink : green} size={11} lines={1}>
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
                              backgroundColor: active
                                ? ink
                                : k
                                ? green
                                : identity(ss[0].workout, f).color,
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
      <Pressable
        accessibilityLabel={full ? 'Show week' : 'Show month'}
        hitSlop={10}
        style={{ alignSelf: 'center', marginTop: -11 }}
        onPress={() => setFull(!full)}
      >
        {full ? (
          <ChevronUp color={muted} size={18} />
        ) : (
          <ChevronDown color={muted} size={18} />
        )}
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
      {sessions.map(s => card(s.workout, s, true))}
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
          <T c={muted}>Nothing planned. Try this from your library.</T>
          {card(plan.workouts[1] || plan.workouts[0], undefined, true)}
        </>
      )}
      <View
        style={{
          marginTop: 9,
          gap: 14,
          paddingTop: 19,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderColor: edge,
        }}
      >
        <View style={css.space}>
          {label(week === monday(date()) ? 'This week' : 'Week totals')}
          <T size={12} c={muted}>
            {pretty(week).split(' ').slice(1).join(' ')} –{' '}
            {pretty(weekly[6]).split(' ').slice(1).join(' ')}
          </T>
        </View>
        <View style={css.row}>
          {[
            [mins(logged), 'Ridden'],
            [mins(planned), 'Remaining'],
            [String(weekly.flatMap(onDay).length), 'To ride'],
          ].map(([val, key]) => (
            <View style={{ flex: 1, gap: 4 }} key={key}>
              <T display size={31}>
                {val}
              </T>
              <T c={muted} size={12}>
                {key}
              </T>
            </View>
          ))}
        </View>
        <View style={{ height: 4, backgroundColor: edge }}>
          <View
            style={{
              height: 4,
              width: ((100 * logged) / Math.max(1, logged + planned) +
                '%') as any,
              backgroundColor: blue,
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
        trackColor={{ false: edge, true: '#516889' }}
        thumbColor={android ? (opts[k] ? accent : muted) : undefined}
        onValueChange={v => {
          if (k === 'mini') setMini(v);
          else options({ [k]: v });
        }}
      />
    </View>
  );
  const selectedDevice = (role: 'trainer' | 'strap') => {
    const trainer = role === 'trainer';
    return (
      <View style={{ ...css.space, minHeight: 35 }}>
        <T style={css.grow}>
          {opts[role + 'Name'] ||
            (trainer ? 'No trainer selected' : 'Optional chest strap')}
        </T>
        {!!opts[role] && (
          <Btn
            small
            title="Forget"
            hint={trainer ? 'Forget trainer' : 'Forget heart rate monitor'}
            on={() => options({ [role]: '', [role + 'Name']: '' })}
          />
        )}
      </View>
    );
  };
  const deviceSettings = (
    <View style={css.card}>
      {toggle('Simulated ride', 'sim')}
      {android && toggle('Floating player', 'mini')}
      {android &&
        opts.mini &&
        (overlayAllowed ? (
          <T c={muted}>Appears over other apps during a ride.</T>
        ) : (
          <>
            <T c={text}>
              Permission needed. Select Crank and allow display over other apps.
            </T>
            <Btn title="Open Android settings" on={() => setMini(true)} />
          </>
        ))}
      {label('Trainer · Bluetooth')}
      {selectedDevice('trainer')}
      {label('Heart rate')}
      {selectedDevice('strap')}
      <Btn
        title={scanning ? 'Scanning…' : 'Find devices'}
        icon={Bluetooth}
        on={() => !scanning && discover()}
      />
      {devices.map(d => {
        const trainer = d.id === opts.trainer;
        const strap = d.id === opts.strap;
        return (
          <View key={d.id} style={{ gap: 8 }}>
            <T>{d.name}</T>
            {trainer || strap ? (
              <View style={{ gap: 4 }}>
                <View
                  accessible
                  accessibilityLiveRegion="polite"
                  style={{ gap: 4 }}
                >
                  <View style={css.row}>
                    <Check size={16} color={green} />
                    <T b size={13} c={green}>
                      {trainer
                        ? 'Trainer selected'
                        : 'Heart rate monitor selected'}
                    </T>
                  </View>
                  <T size={13} c={muted}>
                    {opts.sim
                      ? 'Simulated rides skip Bluetooth.'
                      : 'Connects when you start a ride.'}
                  </T>
                </View>
                {trainer && opts.sim && (
                  <Btn
                    small
                    title="Turn off simulation"
                    on={() => options({ sim: false })}
                  />
                )}
              </View>
            ) : (
              <View style={{ ...css.row, flexWrap: 'wrap' }}>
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
            )}
          </View>
        );
      })}
      {chosen && <Btn primary icon={Play} title="Start ride" on={start} />}
    </View>
  );
  const back = () =>
    page === 'devices' && chosen ? setPage('detail') : home(tab);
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
        <View style={{ gap: 5 }}>
          {label(summary.sim ? 'Simulation complete' : 'Ride complete', lime)}
          <T display lines={2} size={44}>
            {summary.name.toUpperCase()}
          </T>
          <T c={muted}>
            {record?.status || 'Saved locally'} · {summary.ftp} W FTP
          </T>
        </View>
        <View
          style={{
            ...css.row,
            justifyContent: 'space-between',
            marginVertical: 6,
          }}
        >
          {[
            ['Time', clock(rows.length)],
            ['Avg power', avg(1) + ' W'],
            ['TSS', Math.round((rows.length * (np / summary.ftp) ** 2) / 36)],
          ].map(([k, v]) => (
            <View key={k} style={{ flex: 1 }}>
              {label(String(k))}
              <T size={42} display>
                {v}
              </T>
            </View>
          ))}
        </View>
        <Chart
          w={{ id: '', name: '', steps: [] }}
          samples={rows}
          f={summary.ftp}
          height={173}
        />
        <View style={{ ...css.row, gap: 22 }}>
          {[
            ['Recorded', lime],
            ['Target', blue],
          ].map(([k, col]) => (
            <View key={k} style={css.row}>
              <View style={{ width: 16, height: 3, backgroundColor: col }} />
              <T size={12} c={muted}>
                {k}
              </T>
            </View>
          ))}
        </View>
        {[
          'Normalised power',
          'Average target',
          'Average cadence',
          'Average heart rate',
        ].map((name, i) => (
          <View
            key={name}
            style={[
              css.space,
              {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderColor: edge,
                paddingTop: 12,
              },
            ]}
          >
            <T c={muted}>{name}</T>
            <T b size={16}>
              {
                [
                  Math.round(np) + ' W',
                  avg(4) + ' W',
                  avg(2) + ' rpm',
                  avg(3) ? avg(3) + ' bpm' : '—',
                ][i]
              }
            </T>
          </View>
        ))}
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
          <Poster
            w={w}
            key={w.id}
            f={f}
            on={() => change({ action: 'schedule', workout: w.id, date: day })}
          />
        ))}
      </>
    );
  else if (chosen) {
    const m = stats(chosen, f);
    body = (
      <>
        <Poster detail w={chosen} f={f} />
        <View style={css.space}>
          {label('Power profile')}
          <View style={{ ...css.row, gap: 7 }}>
            <Svg width={17} height={4}>
              <Path
                d="M0 2 H17"
                stroke={muted}
                strokeDasharray="3 2"
                strokeWidth={1}
              />
            </Svg>
            <T size={12} c={muted}>
              FTP {f} W
            </T>
          </View>
        </View>
        <Chart w={chosen} f={f} height={102} />
        <View style={[css.space, { marginTop: -10 }]}>
          {[0, 0.25, 0.5, 0.75, 1].map(q => (
            <T key={q} size={11} c={muted}>
              {clock(Math.round(m.seconds * q))}
            </T>
          ))}
        </View>
        <Btn
          title={opts.sim ? 'Start simulation' : 'Start ride'}
          primary
          icon={Play}
          on={start}
        />
        <View style={{ ...css.space, flexWrap: 'wrap', gap: 8 }}>
          <Pressable
            style={css.row}
            onPress={() => setPage('devices')}
            hitSlop={8}
          >
            <Bluetooth size={17} color={blue} />
            <T b>
              {opts.sim ? 'Simulator' : opts.trainerName || 'Connect trainer'}
            </T>
          </Pressable>
          {session ? (
            <View style={css.row}>
              <Btn small title="Reschedule" on={() => setMove(!move)} />
              <Btn
                small
                danger
                title="Remove"
                on={() => change({ action: 'remove', session: session.id })}
              />
            </View>
          ) : (
            <Btn
              small
              title="Schedule"
              icon={CalendarPlus}
              on={() => setMove(!move)}
            />
          )}
        </View>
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
        <View style={{ marginTop: 8, gap: 13 }}>
          {label('Intervals  /  ' + chosen.steps.length)}
          {chosen.steps.map((s, i) => {
            const a = target(s, f, 0),
              b = target(s, f, s.seconds);
            return (
              <View
                key={i}
                style={[
                  css.row,
                  {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderColor: edge,
                    paddingTop: 13,
                    gap: 14,
                  },
                ]}
              >
                <T c={muted} size={12}>
                  {i + 1}
                </T>
                <View
                  style={{
                    width: 4,
                    height: 24,
                    backgroundColor: a >= f * 0.8 ? blue : '#4c6085',
                    borderRadius: 2,
                  }}
                />
                <T b style={{ width: 54 }}>
                  {clock(s.seconds)}
                </T>
                <T c={muted} style={css.grow}>
                  {s.free
                    ? 'Free ride'
                    : s.ramp
                    ? s.ramp.join('–') + '%'
                    : s.ftp
                    ? s.ftp + '% FTP'
                    : 'Fixed'}
                </T>
                <T b>{s.free ? '—' : (s.ramp ? a + '–' + b : a) + ' W'}</T>
              </View>
            );
          })}
        </View>
      </>
    );
  } else if (tab === 0)
    body = (
      <View
        style={{ flexDirection: splitCalendar ? 'row' : 'column', gap: 22 }}
      >
        <View style={splitCalendar ? { flex: 1.7 } : undefined}>
          {calendar}
        </View>
        <View
          style={
            splitCalendar
              ? { flex: 1 }
              : wide
              ? { width: '100%', maxWidth: 560, alignSelf: 'center' }
              : undefined
          }
        >
          {details}
        </View>
      </View>
    );
  else if (tab === 1)
    body = (
      <>
        <View style={css.space}>
          <T size={29} b>
            Library
          </T>
          <T c={muted} size={13}>
            {plan.workouts.length} saved
          </T>
        </View>
        {wide ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
            {plan.workouts.map(w => (
              <View key={w.id} style={{ width: width >= 1100 ? '32%' : '48%' }}>
                {card(w)}
              </View>
            ))}
          </View>
        ) : (
          plan.workouts.map(w => card(w))
        )}
      </>
    );
  else
    body = (
      <>
        <T size={29} b>
          Settings
        </T>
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
                  await request('ftp', { ftp: +ftp, version });
                  await refresh();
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
          {label('Account · ' + status)}
          <T>
            {account.rider === 'original'
              ? 'Personal account'
              : 'Rider ' + account.rider.slice(0, 8)}
          </T>
          {account.legacy || status === 'Sign in again' ? (
            <>
              <T>
                {account.legacy
                  ? 'Link your rides and workouts to a Crank account so you can access them on other devices.'
                  : 'Sign in to keep syncing your workouts and rides.'}
              </T>
              <Btn
                title={account.legacy ? 'Link account' : 'Sign in'}
                on={showLogin}
                primary
              />
            </>
          ) : (
            <>
              <Btn title="Connected apps" on={loadConnections} />
              {connections?.length === 0 && (
                <T c={muted}>No training apps connected.</T>
              )}
              {connections?.map(c => (
                <View style={css.space} key={c.id}>
                  <View style={css.grow}>
                    <T b>{c.host}</T>
                    <T c={muted} size={12}>
                      {new Date(c.created * 1000).toLocaleDateString()}
                    </T>
                  </View>
                  <Btn
                    small
                    title="Revoke"
                    on={() =>
                      Alert.alert(
                        'Revoke access?',
                        c.host + ' will lose access to your training data.',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Revoke',
                            onPress: () =>
                              request('connections', { id: c.id })
                                .then(loadConnections)
                                .catch(notify),
                          },
                        ],
                      )
                    }
                  />
                </View>
              ))}
            </>
          )}
          {!account.legacy && <Btn title="Sign out" on={signOut} />}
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
      <View style={[css.space, { paddingHorizontal: 20, paddingVertical: 16 }]}>
        {header ? (
          <Pressable hitSlop={10} style={css.row} onPress={back}>
            <ArrowLeft color={white} size={21} />
            <T b size={17}>
              {summary
                ? 'Ride summary'
                : page === 'detail'
                ? 'Workout'
                : page === 'plan'
                ? 'Plan a ride'
                : 'Devices'}
            </T>
          </Pressable>
        ) : (
          <Logo />
        )}
        <Pressable style={css.row} hitSlop={9} onPress={() => home(2)}>
          {status === 'Synced' ? (
            <CloudCheck size={17} color={green} />
          ) : (
            <Smartphone size={15} color={muted} />
          )}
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
          padding: 20,
          paddingTop: header ? 6 : 10,
          gap: 16,
          maxWidth: wide && !header && tab !== 2 ? 1300 : 680,
          width: '100%',
          alignSelf: 'center',
          paddingBottom: 24,
        }}
      >
        {body}
      </ScrollView>
      <View
        style={[
          css.space,
          {
            backgroundColor: bg,
            borderTopWidth: StyleSheet.hairlineWidth,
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
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === i }}
            style={{ alignItems: 'center', gap: 5, flex: 1 }}
          >
            {tab === i && (
              <View
                style={{
                  position: 'absolute',
                  height: 2,
                  width: 28,
                  top: -12,
                  borderRadius: 1,
                  backgroundColor: blue,
                }}
              />
            )}
            <Icon
              color={tab === i ? blue : muted}
              size={20}
              strokeWidth={tab === i ? 2 : 1.65}
            />
            <T b size={11.5} c={tab === i ? blue : muted}>
              {['Calendar', 'Library', 'Settings'][i]}
            </T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
function Rider() {
  const [account, setAccount] = useState<Account | null>();

  const [message, setMessage] = useState('');
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    Account.restore()
      .then(setAccount)
      .catch(() => {
        setMessage('Could not open your saved sign-in.');
        setAccount(null);
      });
  }, []);
  async function ready() {
    const native = await call('state');
    if (native.active || (account && native.done))
      throw Error('Finish saving the current ride first.');
  }
  async function login(native: boolean) {
    await ready();
    const prior = account || undefined;
    const next = native
      ? await Account.fromClerk(prior)
      : await Account.signIn(prior);
    setAccount(next);
    setGeneration(n => n + 1);
  }
  async function logout() {
    try {
      await ready();
      await account?.signOut();
      setMessage('');
      setAccount(null);
    } catch (e) {
      notify(e);
    }
  }
  if (account === undefined)
    return (
      <View
        style={{ ...css.grow, alignItems: 'center', justifyContent: 'center' }}
      >
        <Logo />
      </View>
    );
  if (account)
    return (
      <Home key={generation} account={account} login={login} logout={logout} />
    );
  return <Welcome finish={login} notice={message} />;
}
export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor={bg} />
      <SafeAreaView style={{ backgroundColor: bg, flex: 1 }}>
        <Rider />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
