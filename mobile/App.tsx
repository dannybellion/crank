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
  Keyboard,
  Alert,
  NativeModules,
  Modal,
  BackHandler,
  Platform,
  PermissionsAndroid,
  AppState,
  useWindowDimensions,
  StatusBar,
  RefreshControl,
  Linking,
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
  TrendingUp,
  Play,
  Pause,
  Bluetooth,
  Check,
  ArrowLeft,
  Info,
  SkipForward,
  RotateCcw,
  Plus,
  Minus,
  CalendarPlus,
} from 'lucide-react-native';
import Chart from './Chart';
import Pager from './Pager';
import { installed, useUpdate } from './update';
import RideAnalysis from './RideAnalysis';
import { heart } from './Palette';
import Library from './Library';
import History, { HistoryView } from './History';
import type { LibraryFilter } from './catalog';
import Agenda, { MonthPicker } from './Agenda';
import {
  clock as rideTime,
  date,
  pretty,
  indexCalendar,
  rideMetrics,
  withSessionDate,
} from './calendar';
import {
  initial,
  stats,
  target,
  intervalLabel,
  Workout,
  Plan,
  Session,
} from './training';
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
} from './Edition';
import Svg, { Path } from 'react-native-svg';
import { CloudCheck, Smartphone } from 'lucide-react-native';
function Btn({
  on,
  title,
  hint,
  icon: Icon,
  primary,
  small,
  danger,
  disabled,
  tint,
  style,
}: any) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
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
          color={tint ?? (primary ? ink : text)}
        />
      )}
      {!!title && (
        <T
          b
          size={small ? 13 : primary ? 16 : 15}
          c={tint ?? (danger ? red : primary ? ink : white)}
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
function FtpField({
  ftp,
  save,
}: {
  ftp: number;
  save: (ftp: number) => Promise<void>;
}) {
  const [value, setValue] = useState(String(ftp)),
    [state, setState] = useState<'saving' | 'saved'>(),
    [error, setError] = useState('');
  useEffect(() => setValue(String(ftp)), [ftp]);
  const idle = !!state || +value === ftp;
  async function submit() {
    if (idle) return Keyboard.dismiss();
    if (+value < 50 || +value > 600)
      return setError('Enter a value between 50 and 600 W.');
    Keyboard.dismiss();
    setState('saving');
    try {
      await save(+value);
      setState('saved');
    } catch (e) {
      setState(undefined);
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <View style={css.card}>
      {label('Functional threshold power · watts')}
      <View style={css.row}>
        <TextInput
          accessibilityLabel="FTP in watts"
          style={[css.input, css.grow, { minWidth: 0 }]}
          keyboardType="number-pad"
          returnKeyType="done"
          maxLength={3}
          editable={state !== 'saving'}
          value={value}
          onChangeText={v => {
            setValue(v.replace(/\D/g, ''));
            setState(undefined);
            setError('');
          }}
          onSubmitEditing={submit}
        />
        <Btn
          title={
            state === 'saving'
              ? 'Saving…'
              : state === 'saved'
              ? 'Saved'
              : 'Save FTP'
          }
          icon={state === 'saved' ? Check : undefined}
          tint={state === 'saved' ? green : undefined}
          disabled={idle}
          style={{ minWidth: 116, opacity: idle && !state ? 0.45 : 1 }}
          on={submit}
        />
      </View>
      {!!error && <T c={red}>{error}</T>}
    </View>
  );
}
const pad = (n: number) => String(n).padStart(2, '0');
const clock = (n: number) => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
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
  update,
  allowed,
  setMini,
  bluetooth,
}: {
  bluetooth: () => void;
  r: any;
  update: () => void;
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
  const act = (op: string) => () => call(op).then(update).catch(notify);
  const workout = useMemo(
    () => ({ id: '', name: '', steps: r.steps }),
    [r.steps],
  );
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
      {stat('Heart rate', r.hr || '—', 'bpm', r.hr ? heart : white)}
    </View>
  );
  const padding = small ? 14 : width > 980 ? 44 : 20;
  const actionHeight = small ? 48 : 56;
  const miniNeedsHelp = android && r.mini && (!allowed || r.overlayFailed);
  const interval = useMemo(
    () => intervalLabel(r.steps, r.ftp, r.index),
    [r.steps, r.ftp, r.index],
  );
  const chart = {
    w: workout,
    f: r.ftp,
    height: small
      ? Math.max(46, available - 308)
      : Math.min(
          300,
          horizontal
            ? available * 0.28
            : Math.max(76, Math.min(available * 0.2, available - 605)),
        ),
    progress: r.elapsed,
    edits: r.edits,
    trace: r.trace,
    heartTrace: r.heartTrace,
  };
  const cue =
    r.notice ||
    (r.autoPaused
      ? 'Start pedalling to resume'
      : r.paused
      ? 'Ready when you are'
      : s.message);
  const cadence = !r.notice && !r.paused && s.cadence;
  const upcoming = n
    ? (n.free
        ? 'Free ride'
        : Math.round((target(n, r.ftp, 0) * r.percent) / 100) + ' W') +
      ' · ' +
      clock(n.seconds)
    : 'Finish';
  const control = (
    hint: string,
    on: () => void,
    Icon: any,
    { plain = false, primary = false } = {},
  ) => (
    <Pressable
      accessibilityLabel={hint}
      accessibilityRole="button"
      onPress={on}
      style={({ pressed }) => ({
        flex: 1,
        height: actionHeight,
        backgroundColor: primary
          ? blue
          : pressed
          ? raised
          : plain
          ? 'transparent'
          : panel,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      {Icon ? (
        <Icon strokeWidth={2} color={primary ? bg : white} size={24} />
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Bluetooth devices"
            style={{
              ...css.row,
              gap: 4,
              backgroundColor: panel,
              paddingHorizontal: 10,
              paddingVertical: 7,
              borderRadius: 12,
            }}
            hitSlop={6}
            onPress={bluetooth}
          >
            <Bluetooth size={18} color={blue} />
            {label(
              r.sim ? 'Sim' : waiting ? 'Setup' : s.free ? 'Free' : 'ERG',
              blue,
            )}
          </Pressable>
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
          <View accessible accessibilityLabel={'Next, ' + upcoming}>
            <T size={small ? 14 : 16} c={muted} lines={1} b>
              {upcoming}
            </T>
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
      {(!!cue || miniNeedsHelp || !!cadence) && (
        <View style={{ gap: small ? 1 : 5 }}>
          {!!cue && (
            <T b size={small ? 14 : 17} lines={2}>
              {cue}
            </T>
          )}
          {miniNeedsHelp && (
            <Pressable
              onPress={showMini}
              accessibilityRole="button"
              hitSlop={5}
            >
              <T b size={13} c={blue}>
                {allowed
                  ? 'Retry floating player'
                  : 'Allow floating player in Android settings'}
              </T>
            </Pressable>
          )}
          {!!cadence && (
            <T size={small ? 12 : 14} c={muted}>
              Aim for {cadence.join('–')} rpm
            </T>
          )}
        </View>
      )}
      <View>
        <Pager
          width={width - insets.left - insets.right - 2 * padding}
          titles={['Whole session', 'Five minutes around now']}
          dotHeight={small ? 16 : 24}
        >
          {[
            <Chart key="all" {...chart} />,
            <Chart key="near" {...chart} around={150} />,
          ]}
        </Pager>
        <View style={css.space}>
          <View
            accessible
            accessibilityLabel={clock(r.elapsed) + ' elapsed'}
            style={css.grow}
          >
            <T b size={16}>
              {clock(r.elapsed)}
            </T>
          </View>
          <T b size={15} c={blue}>
            {waiting ? 'Connecting' : r.paused ? 'Paused' : interval}
          </T>
          <View
            accessible
            accessibilityLabel={clock(total - progress) + ' left'}
            style={[css.grow, { alignItems: 'flex-end' }]}
          >
            <T b size={16}>
              {clock(total - progress)}
            </T>
          </View>
        </View>
      </View>
      <View
        style={{
          flexDirection: horizontal ? 'row' : 'column',
          gap: 8,
          width: '100%',
          maxWidth: horizontal ? 1000 : 580,
          alignSelf: 'center',
        }}
      >
        <View
          style={{
            ...css.row,
            flex: horizontal ? 1 : undefined,
            gap: 0,
            borderRadius: 13,
            backgroundColor: panel,
          }}
        >
          {control('Lower intensity', act('minus'), Minus, { plain: true })}
          <T
            b
            size={18}
            fixed
            lines={1}
            style={{ width: 64, textAlign: 'center' }}
          >
            {r.percent}%
          </T>
          {control('Raise intensity', act('plus'), Plus, { plain: true })}
        </View>
        <View style={{ ...css.row, flex: horizontal ? 1 : undefined, gap: 8 }}>
          {control('Restart interval', act('repeat'), RotateCcw)}
          {control('Add one minute', act('extend'), null)}
          {control('Skip interval', act('skip'), SkipForward)}
          {/* Rarely needed mid-ride, so it only stands out when it's the way on. */}
          {waiting
            ? control(
                r.trainerDetails ? 'Trainer details' : 'Choose trainer',
                r.trainerDetails ? showTrainer : bluetooth,
                Bluetooth,
                { primary: true },
              )
            : control(
                r.paused ? 'Resume ride' : 'Pause ride',
                act('pause'),
                r.paused ? Play : Pause,
                { primary: r.paused },
              )}
        </View>
      </View>
    </ScrollView>
  );
}
type Connection = { id: string; host: string; created: number };
const tabs = [
  ['Calendar', CalendarDays],
  ['History', TrendingUp],
  ['Library', Layers],
  ['Settings', Settings2],
] as const;
type Tab = (typeof tabs)[number][0];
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
  const fetchRide = useCallback(
    (id: string) => request('ride/' + id),
    [request],
  );
  const updater = useUpdate();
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
    wide = width > 700;
  const [library, browse] = useState<LibraryFilter>({ query: '' });
  const [past, setPast] = useState<HistoryView>({ range: '3M' });
  const [agendaKey, resetAgenda] = useState(0);
  const [tab, setTab] = useState<Tab>('Calendar'),
    [day, setDay] = useState(date());
  const [plan, setPlan] = useState<Plan>(initial),
    [version, setVersion] = useState(0),
    [rides, setRides] = useState<any[]>([]),
    [status, setStatus] = useState('Syncing');
  const [chosen, choose] = useState<Workout>(),
    [session, pick] = useState<Session>(),
    [page, setPage] = useState(''),
    [live, setLive] = useState<any>(),
    [summary, show] = useState<any>();
  const [wahoo, setWahoo] = useState<string>();
  const [latest, setLatest] = useState(false),
    [devices, setDevices] = useState<any[]>([]),
    [scanning, scan] = useState(false),
    [opts, setOpts] = useState<any>({
      sim: !!account.standalone,
      mini: false,
      trainer: '',
      strap: '',
    });
  const [busy, setBusy] = useState(false),
    [move, setMove] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [overlayAllowed, setOverlayAllowed] = useState(false);
  function checkOverlay() {
    if (android)
      call('overlayState')
        .then(r => setOverlayAllowed(!!r.allowed))
        .catch(() => setOverlayAllowed(false));
  }
  const pollRide = useRef(() => {});
  const saving = useRef(false),
    refreshing = useRef(false);
  const currentOptions = useRef(opts);
  const options = useCallback(
    async (v: any) => {
      const o = { ...currentOptions.current, ...v };
      currentOptions.current = o;
      setOpts(o);
      await Store.setItem(devicesKey, JSON.stringify(o));
    },
    [devicesKey],
  );
  const setMini = useCallback(
    async (enabled: boolean) => {
      try {
        await call('setOverlay', { enabled });
        await options({ mini: enabled });
        await Store.setItem(account.key('miniChoice'), 'done');
        if (enabled) await call('overlay');
        checkOverlay();
      } catch (error) {
        notify(error);
      }
    },
    [account, options],
  );
  function apply(data: any) {
    setPlan(data.plan);
    setVersion(data.version);
    setRides(data.rides);
    setWahoo(data.wahoo);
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
  const home = useCallback((t: Tab) => {
    setTab(t);
    choose(undefined);
    pick(undefined);
    show(undefined);
    setDetailsOpen(false);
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
      if (o) {
        currentOptions.current = JSON.parse(o);
        setOpts(currentOptions.current);
      }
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
    let trace: number[] = [],
      heartTrace: number[] = [];
    let polling = false,
      again = false,
      last = '',
      steps: any,
      edits: any;
    // Reuse equal lists so the chart only redraws when the ride moves on.
    const keep = (old: any, value: any) =>
      JSON.stringify(old) === JSON.stringify(value) ? old : value;
    async function readRide() {
      if (saving.current || polling) return;
      polling = true;
      again = false;
      try {
        const raw = await NativeModules.Ride.call(
          'state',
          JSON.stringify({ traceFrom: trace.length }),
        );
        if (raw === last) return;
        last = raw;
        const r = JSON.parse(raw);
        if (r.active) {
          r.steps = steps = keep(steps, r.steps);
          r.edits = edits = keep(edits, r.edits);
          if (r.trace?.length) trace = trace.concat(r.trace);
          if (r.heartTrace?.length)
            heartTrace = heartTrace.concat(r.heartTrace);
          setLive({ ...r, trace, heartTrace });
        } else {
          trace = [];
          heartTrace = [];
        }
        if (r.done && !saving.current) {
          saving.current = true;
          const ride = await call('result');
          if (ride.samples?.length) {
            const key = recordingKey(ride);
            await Store.setItem(key, JSON.stringify(ride));
            if (key === pendingPrefix + ride.id) {
              home('Calendar');
              show(ride);
              setDay(date(new Date(ride.started)));
            }
          }
          await call('clear');
          setPairing(false);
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
        // A control was pressed while the previous reading was on its way.
        if (again) readRide();
      }
    }
    pollRide.current = () => {
      again = true;
      readRide();
    };
    const poll = setInterval(readRide, 250);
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
  const planOn = useCallback((d: string) => {
    setDay(d);
    setPage('plan');
  }, []);
  async function change(c: any, returnHome = true) {
    try {
      const saved = await request('plan', { version, changes: [c] });
      if (c.action === 'move') {
        setVersion(saved.version);
        setPlan(current => withSessionDate(current, c.session, c.date));
        // A drag only changes one date. Avoid reloading every workout and
        // profile before the rider can pick up the next card.
        if (!returnHome) {
          try {
            const cached = await Store.getItem(cacheKey);
            const snapshot = cached && JSON.parse(cached);
            if (snapshot?.version === version) {
              snapshot.plan = withSessionDate(snapshot.plan, c.session, c.date);
              snapshot.version = saved.version;
              await Store.setItem(cacheKey, JSON.stringify(snapshot));
            } else {
              await refresh();
            }
          } catch {
            await refresh();
          }
          return;
        }
      }
      await refresh();
      if (returnHome) home('Calendar');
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
      else if (tab === 'Library' && library.query)
        browse({ ...library, query: '' });
      else if (tab === 'Library' && library.group) browse({ query: '' });
      else if (tab !== 'Calendar') home('Calendar');
      else return false;
      return true;
    });
    return () => sub.remove();
  }, [page, summary, tab, live, chosen, move, home, library]);
  const riding = !!live;
  const prompted = useRef(false);
  useEffect(() => {
    if (!android || !riding || !gate || prompted.current) return;
    let cancelled = false;
    const key = account.key('miniChoice');
    Promise.all([Store.getItem(key), call('overlayState')])
      .then(([choice, state]) => {
        if (
          cancelled ||
          choice ||
          (state.allowed && currentOptions.current.mini)
        )
          return;
        prompted.current = true;
        Alert.alert(
          'Use the floating player?',
          state.allowed
            ? 'Keep power and ride controls visible when you switch apps.'
            : 'Keep power and ride controls visible over other apps. Choose Crank in Android settings and allow display over other apps. Then return to your ride.',
          [
            {
              text: 'Not now',
              style: 'cancel',
              onPress: () => Store.setItem(key, 'done').catch(notify),
            },
            {
              text: state.allowed ? 'Turn on' : 'Open settings',
              onPress: () => setMini(true),
            },
          ],
        );
      })
      .catch(notify);
    return () => {
      cancelled = true;
    };
  }, [riding, gate, account, setMini]);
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
  async function selectDevice(role: 'trainer' | 'strap', id = '', name = '') {
    try {
      if (live && !live.sim) await call('selectDevice', { role, id, name });
      await options({
        [role]: id,
        [role + 'Name']: name,
        ...(role === 'trainer' && id && !live ? { sim: false } : {}),
      });
    } catch (e) {
      notify(e);
    }
  }
  const deviceStatus = (trainer: boolean) =>
    live && !live.sim
      ? (trainer ? live.trainerReady : live.strapReady)
        ? 'Connected'
        : 'Connecting…'
      : opts.sim
      ? 'Simulated rides skip Bluetooth.'
      : 'Connects when you start a ride.';
  const selectedDevice = (role: 'trainer' | 'strap') => {
    const trainer = role === 'trainer';
    return (
      <View style={{ ...css.space, minHeight: 35 }}>
        <View style={css.grow}>
          <T>
            {opts[role + 'Name'] ||
              (trainer ? 'No trainer selected' : 'Optional chest strap')}
          </T>
          {!!opts[role] && live && !live.sim && (
            <T
              size={13}
              c={
                (trainer ? live.trainerReady : live.strapReady) ? green : muted
              }
            >
              {deviceStatus(trainer)}
            </T>
          )}
        </View>
        {!!opts[role] && (
          <Btn
            small
            title="Forget"
            hint={trainer ? 'Forget trainer' : 'Forget heart rate monitor'}
            on={() => selectDevice(role)}
          />
        )}
      </View>
    );
  };
  const deviceSettings = (
    <View style={css.card}>
      {!live && toggle('Simulated ride', 'sim')}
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
      {live && (
        <T c={muted}>
          {live.sim
            ? 'This ride uses simulated data. Selections apply to future Bluetooth rides.'
            : 'Changing trainer pauses your ride. You can change your heart rate monitor while riding.'}
        </T>
      )}
      {label('Trainer · Bluetooth')}
      {selectedDevice('trainer')}
      {live?.trainerDetails && (
        <Btn
          small
          title="Trainer details"
          on={() => Alert.alert('Trainer details', live.trainerDetails)}
        />
      )}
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
                    {deviceStatus(trainer)}
                  </T>
                </View>
                {!live && trainer && opts.sim && (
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
                  on={() => selectDevice('trainer', d.id, d.name)}
                />
                <Btn
                  small
                  title="Use as HR"
                  on={() => selectDevice('strap', d.id, d.name)}
                />
              </View>
            )}
          </View>
        );
      })}
      {!live && chosen && (
        <Btn primary icon={Play} title="Start ride" on={start} />
      )}
    </View>
  );
  if (live)
    return (
      <>
        <Player
          r={live}
          update={() => pollRide.current()}
          allowed={overlayAllowed}
          setMini={setMini}
          bluetooth={() => setPairing(true)}
        />
        {pairing && (
          <Modal
            visible
            animationType="slide"
            onRequestClose={() => setPairing(false)}
          >
            <SafeAreaView
              style={{ flex: 1, backgroundColor: bg, paddingHorizontal: 18 }}
            >
              <View style={{ ...css.space, paddingVertical: 12 }}>
                <T size={22} b>
                  Bluetooth
                </T>
                <Btn small title="Back to ride" on={() => setPairing(false)} />
              </View>
              <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
                {deviceSettings}
              </ScrollView>
            </SafeAreaView>
          </Modal>
        )}
      </>
    );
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
          await request('ftp', { ftp: data.ftp, version });
          await refresh();
        }}
        scan={discover}
        scanning={scanning}
        devices={devices}
        opts={opts}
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
  const openRide = async (r: any) => {
    try {
      const ride = r.samples ? r : await fetchRide(r.id);
      setDay(date(new Date(r.started)));
      show(ride);
    } catch (e) {
      notify(e);
    }
  };
  const back = () =>
    page === 'devices' && chosen ? setPage('detail') : home(tab);
  const header = page || summary;
  const record = summary && rides.find(r => r.id === summary.id);
  let body: React.ReactNode;
  if (summary) {
    const started = new Date(summary.started);
    const rows: number[][] = summary.samples;
    const avg = (i: number) =>
      Math.round(rows.reduce((n, s) => n + s[i], 0) / rows.length);
    const { np, tss } = rideMetrics(rows, summary.ftp);
    const unsent = !summary.sim && record?.status === 'On device';
    const top = (
      <>
        {detailsOpen && (
          <View style={{ gap: 5 }}>
            <T c={muted} size={13}>
              {pretty(date(started)) +
                ' · ' +
                started.toLocaleTimeString('en-GB', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
            </T>
            <T c={muted} size={13}>
              {[
                summary.ftp + ' W FTP',
                !summary.sim &&
                  record?.status !== 'On device' &&
                  (record?.status || 'Saved locally'),
                status !== 'Synced' && status,
              ]
                .filter(Boolean)
                .join(' · ')}
            </T>
          </View>
        )}
        {(summary.sim || unsent) && (
          <T c={muted} size={13}>
            {summary.sim ? 'Simulation' : 'Saved on this device'}
          </T>
        )}
        <View
          style={{
            ...css.row,
            justifyContent: 'space-between',
            gap: 14,
            marginVertical: 6,
          }}
        >
          {[
            ['Time', rideTime(rows.length)],
            ['Avg power', avg(1) ? avg(1) + ' W' : '—'],
            ['TSS', tss || '—'],
          ].map(([k, v]) => (
            <View key={k} style={{ flex: k === 'Time' ? 1.35 : 1 }}>
              <T c={muted} size={13}>
                {k}
              </T>
              <T size={42} display lines={1}>
                {v}
              </T>
            </View>
          ))}
        </View>
      </>
    );
    body = (
      <RideAnalysis
        key={summary.id}
        header={top}
        ride={summary}
        np={np}
        rides={rides}
        fetchRide={fetchRide}
        cacheKey={account.key('powerCurves')}
        online={status === 'Synced'}
      />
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
            <MonthPicker
              day={day}
              select={setDay}
              index={indexCalendar(plan, rides)}
            />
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
  } else if (tab === 'Calendar')
    body = (
      <Agenda
        key={agendaKey}
        day={day}
        select={setDay}
        plan={plan}
        rides={rides}
        busy={busy}
        refresh={refresh}
        online={status === 'Synced'}
        fetchRide={fetchRide}
        cacheKey={account.key('previews')}
        moveSession={(id, destination) =>
          change({ action: 'move', session: id, date: destination }, false)
        }
        planOn={planOn}
        workout={s => {
          setDay(s.date);
          open(s.workout, s);
        }}
        recording={openRide}
      />
    );
  else if (tab === 'History')
    body = (
      <History
        rides={rides}
        fetchRide={fetchRide}
        cacheKey={account.key('measured')}
        open={openRide}
        view={past}
        setView={setPast}
      />
    );
  else if (tab === 'Library')
    body = (
      <Library
        workouts={plan.workouts}
        ftp={f}
        filter={library}
        browse={browse}
        open={open}
      />
    );
  else
    body = (
      <>
        <T size={29} b>
          Settings
        </T>
        <FtpField
          ftp={f}
          save={async value => {
            await request('ftp', { ftp: value, version });
            await refresh();
          }}
        />
        {deviceSettings}
        {account.standalone ? (
          <View style={css.card}>
            <T b>On this phone</T>
            <T>
              Workouts and rides are stored on this phone only. Uninstalling
              Crank deletes them. Cloud sync is unavailable in this preview.
            </T>
          </View>
        ) : (
          <>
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
          </>
        )}
        {!!wahoo && (
          <View style={css.card}>
            <View style={[css.space, { gap: 12 }]}>
              <View style={css.grow}>
                <T b>Wahoo</T>
                <T size={13} c={muted}>
                  {{
                    on: 'Connected. New rides appear in Crank by themselves.',
                    importing:
                      'Connected. Bringing in your rides from the past year.',
                    expired: 'Wahoo signed you out. Connect again to carry on.',
                  }[wahoo] ??
                    'Bring in rides you record with a Wahoo bike computer.'}
                </T>
              </View>
              {wahoo === 'on' || wahoo === 'importing' ? (
                <Btn
                  small
                  title="Disconnect"
                  hint="Disconnect Wahoo"
                  on={() =>
                    Alert.alert(
                      'Disconnect Wahoo?',
                      'New rides will stop coming in. The ones already in Crank stay.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Disconnect',
                          onPress: () =>
                            request('wahoo/disconnect', {})
                              .then(refresh)
                              .catch(notify),
                        },
                      ],
                    )
                  }
                />
              ) : (
                <Btn
                  small
                  title="Connect"
                  hint="Connect Wahoo"
                  on={() =>
                    request('wahoo/connect', {})
                      .then(({ url }) => Linking.openURL(url))
                      .catch(notify)
                  }
                />
              )}
            </View>
          </View>
        )}
        {!!installed && (
          <View style={[css.card, css.space]}>
            <View style={css.grow}>
              <T b>Crank {installed}</T>
              <T size={13} c={muted}>
                {updater.update
                  ? updater.update.version + ' is ready to install'
                  : latest
                  ? 'You have the latest version'
                  : 'Updates come from GitHub'}
              </T>
            </View>
            <Btn
              small
              title={updater.update ? updater.title : 'Check for updates'}
              on={() =>
                updater.update
                  ? updater.install()
                  : updater
                      .check()
                      .then(found => setLatest(!found))
                      .catch(notify)
              }
            />
          </View>
        )}
      </>
    );
  return (
    <View style={css.grow}>
      {summary ? (
        <View
          style={{
            ...css.row,
            paddingHorizontal: 20,
            paddingVertical: 16,
            gap: 14,
            maxWidth: 680,
            width: '100%',
            alignSelf: 'center',
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to calendar"
            hitSlop={12}
            onPress={back}
          >
            <ArrowLeft color={white} size={22} />
          </Pressable>
          <T style={css.grow} b size={23} lines={2}>
            {summary.name}
          </T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ride details"
            hitSlop={12}
            accessibilityState={{ expanded: detailsOpen }}
            onPress={() => setDetailsOpen(v => !v)}
          >
            <Info size={20} color={detailsOpen ? blue : muted} />
          </Pressable>
        </View>
      ) : (
        <View
          style={[css.space, { paddingHorizontal: 20, paddingVertical: 16 }]}
        >
          {header ? (
            <Pressable hitSlop={10} style={css.row} onPress={back}>
              <ArrowLeft color={white} size={21} />
              <T b size={17}>
                {page === 'detail'
                  ? 'Workout'
                  : page === 'plan'
                  ? 'Plan a ride'
                  : 'Devices'}
              </T>
            </Pressable>
          ) : (
            <Logo />
          )}
          <Pressable
            style={css.row}
            hitSlop={9}
            onPress={() => home('Settings')}
          >
            {!account.standalone && status === 'Synced' ? (
              <CloudCheck size={17} color={green} />
            ) : (
              <Smartphone size={15} color={muted} />
            )}
            <T size={12} c={muted}>
              {account.standalone && status === 'Synced'
                ? 'On this phone'
                : status}
            </T>
          </Pressable>
        </View>
      )}
      {updater.update && !header && tab !== 'Settings' && (
        <View
          style={{
            ...css.space,
            marginHorizontal: 20,
            marginBottom: 10,
            paddingLeft: 14,
            padding: 8,
            borderRadius: 14,
            backgroundColor: panel,
          }}
        >
          <T b>Crank {updater.update.version} is ready</T>
          <Btn
            small
            title={updater.title}
            hint={'Update Crank to ' + updater.update.version}
            on={updater.install}
          />
        </View>
      )}
      {summary || (tab === 'Calendar' && !header) ? (
        body
      ) : (
        <ScrollView
          key={page || (tab === 'Library' ? library.group || tab : tab)}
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
            maxWidth:
              wide &&
              !header &&
              tab === 'Library' &&
              (library.group || library.query.trim())
                ? 1300
                : 680,
            width: '100%',
            alignSelf: 'center',
            paddingBottom: 24,
          }}
        >
          {body}
        </ScrollView>
      )}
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
        {tabs.map(([name, Icon]) => (
          <Pressable
            key={name}
            onPress={() => {
              if (name === 'Calendar' && tab === name && !header) {
                setDay(date());
                resetAgenda(n => n + 1);
              }
              if (name === 'Library') browse({ query: '' });
              home(name);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === name }}
            style={{ alignItems: 'center', gap: 5, flex: 1 }}
          >
            {tab === name && (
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
              color={tab === name ? blue : muted}
              size={20}
              strokeWidth={tab === name ? 2 : 1.65}
            />
            <T b size={11.5} c={tab === name ? blue : muted}>
              {name}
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
