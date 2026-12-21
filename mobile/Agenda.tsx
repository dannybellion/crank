import Store from '@react-native-async-storage/async-storage';
import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useLayoutEffect,
  useSyncExternalStore,
} from 'react';
import {
  Animated,
  GestureResponderEvent,
  BackHandler,
  View,
  Pressable,
  ScrollView,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import {
  Check,
  CircleDashed,
  FlaskConical,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Play,
} from 'lucide-react-native';
import Svg, { Path, Defs, LinearGradient, Stop } from 'react-native-svg';
import {
  T,
  css,
  completedPanel,
  muted,
  white,
  edge,
  blue,
  green,
  ink,
  panel,
  raised,
  danger,
} from './Edition';
import Chart from './Chart';
import { previewHeight, useSessionDrag } from './useSessionDrag';
import { Plan, Session } from './training';
import {
  add,
  date,
  Day,
  duration,
  indexCalendar,
  monday,
  parse,
  pretty,
  Recording,
  rideMetrics,
  weekOf,
  withSessionDate,
} from './calendar';

type Index = Map<string, Day>;
type Metrics = ReturnType<typeof rideMetrics>;
type Week = ReturnType<typeof weekOf>;
type Selection = { day: string; select: (day: string) => void };
const month = (day: string) =>
  parse(day).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const shortMonth = (day: string) =>
  parse(day).toLocaleDateString('en-GB', { month: 'short' });
const weekday = (day: string) =>
  parse(day).toLocaleDateString('en-GB', { weekday: 'short' });
const numeral = (day: string) => Number(day.slice(-2));
const time = (start: number) =>
  new Date(start).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
function range(a: string, b: string) {
  return (
    numeral(a) +
    (a.slice(0, 7) === b.slice(0, 7) ? '' : ' ' + shortMonth(a)) +
    '–' +
    numeral(b) +
    ' ' +
    shortMonth(b)
  );
}
function Navigation({
  title,
  unit,
  shift,
  today,
}: {
  title: React.ReactNode;
  unit: string;
  shift: (n: number) => void;
  today?: () => void;
}) {
  return (
    <View style={css.space}>
      {title}
      <View style={s.controls}>
        {today && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Today"
            onPress={today}
            style={s.today}
          >
            <T b c={blue} size={13}>
              Today
            </T>
          </Pressable>
        )}
        {[-1, 1].map(n => {
          const Icon = n < 0 ? ChevronLeft : ChevronRight;
          return (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityLabel={(n < 0 ? 'Previous ' : 'Next ') + unit}
              style={s.tap}
              onPress={() => shift(n)}
            >
              <Icon color={white} size={21} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
export function MonthPicker({
  day,
  select,
  index,
}: { index: Index } & Selection) {
  const [cursor, browse] = useState(day);
  const first = cursor.slice(0, 8) + '01',
    start = monday(first);
  const today = date();
  function shift(n: number) {
    const d = parse(first);
    d.setMonth(d.getMonth() + n);
    browse(date(d));
  }
  function choose(d: string) {
    browse(d);
    select(d);
  }
  const rows = Array.from({ length: 6 }, (_, i) => add(start, i * 7)).filter(
    d => d.slice(0, 7) <= first.slice(0, 7),
  );
  return (
    <View style={s.month}>
      <Navigation
        title={
          <T b size={19} lines={1} style={css.grow}>
            {month(cursor)}
          </T>
        }
        unit="month"
        shift={shift}
        today={() => choose(today)}
      />
      <View style={css.row}>
        {'MTWTFSS'.split('').map((c, i) => (
          <T key={i} c={muted} size={12} style={s.center}>
            {c}
          </T>
        ))}
      </View>
      {rows.map(row => (
        <View key={row} style={css.row}>
          {Array.from({ length: 7 }, (_, i) => {
            const d = add(row, i),
              info = index.get(d),
              active = d === day;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={pretty(d)}
                accessibilityState={{ selected: active }}
                key={d}
                style={[s.cell, active && { backgroundColor: blue }]}
                onPress={() => choose(d)}
              >
                <T
                  b
                  size={15}
                  c={
                    active
                      ? ink
                      : d === today
                      ? blue
                      : d.slice(0, 7) === first.slice(0, 7)
                      ? white
                      : muted
                  }
                >
                  {numeral(d)}
                </T>
                <View style={s.marks}>
                  {!!info?.rides.length && (
                    <View
                      style={[s.dot, { backgroundColor: active ? ink : green }]}
                    />
                  )}
                  {!!info?.sessions.length && (
                    <View
                      style={[s.dot, { backgroundColor: active ? ink : blue }]}
                    />
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function Profile({
  metrics,
  ftp,
  color,
}: {
  metrics: Metrics;
  ftp: number;
  color: string;
}) {
  const { watts } = metrics,
    peak = Math.max(ftp, ...watts, 1);
  const line = watts
    .map(
      (p, i) =>
        (i ? 'L' : 'M') +
        ((i * 300) / Math.max(1, watts.length - 1)).toFixed(1) +
        ' ' +
        (39 - (p * 36) / peak).toFixed(1),
    )
    .join('');
  return (
    <Svg
      height={42}
      width="100%"
      viewBox="0 0 300 42"
      preserveAspectRatio="none"
    >
      <Defs>
        <LinearGradient id="power" x1="0%" x2="0%" y1="0%" y2="100%">
          <Stop offset="0" stopColor={color} stopOpacity={0.42} />
          <Stop offset="1" stopColor={color} stopOpacity={0.03} />
        </LinearGradient>
      </Defs>
      <Path d={line + 'L300 42H0Z'} fill="url(#power)" />
      <Path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type Actions = {
  planOn: (day: string) => void;
  workout: (session: Session) => void;
  recording: (ride: Recording) => void;
};
function Item({
  name,
  state,
  detail,
  onPress,
  chart,
  meta,
  failed = false,
  onHold,
}: {
  name: string;
  state: 'Planned' | 'Completed' | 'Simulation' | 'Not ridden';
  detail: string;
  onPress: () => void;
  chart?: React.ReactNode;
  meta?: string;
  failed?: boolean;
  onHold?: (event: GestureResponderEvent) => void;
}) {
  const note =
    state === 'Not ridden'
      ? state
      : state === 'Simulation'
      ? [state, meta].filter(Boolean).join(' · ')
      : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[state, name, detail, meta]
        .filter(Boolean)
        .join(' · ')}
      onPress={onPress}
      accessibilityHint={onHold ? 'Hold and drag to another day' : undefined}
      delayLongPress={240}
      onLongPress={onHold}
      style={({ pressed }) => [
        s.card,
        state === 'Completed' && s.completed,
        pressed && s.pressed,
      ]}
    >
      <View style={css.row}>
        <T size={19} b lines={2} style={css.grow}>
          {name}
        </T>
        {state === 'Completed' && (
          <>
            <T size={12} c={failed ? danger : muted}>
              {meta}
            </T>
            <View style={s.check}>
              <Check size={15} strokeWidth={3} color={completedPanel} />
            </View>
          </>
        )}
        {state === 'Planned' && <Play size={15} color={blue} fill={blue} />}
        {state === 'Not ridden' && <CircleDashed size={18} color={muted} />}
        {state === 'Simulation' && <FlaskConical size={18} color={muted} />}
      </View>
      <T c={muted} size={13}>
        {detail}
      </T>
      {note && (
        <T size={12} c={failed ? danger : muted}>
          {note}
        </T>
      )}
      {chart}
    </Pressable>
  );
}

function WeekHeading({
  week,
  onPosition,
}: {
  week: Week;
  onPosition?: (y: number) => void;
}) {
  const { days, actual, remaining } = week;
  return (
    <View
      collapsable={false}
      style={s.weekHeading}
      onLayout={
        onPosition ? e => onPosition(e.nativeEvent.layout.y) : undefined
      }
    >
      <T size={13} c={muted} b>
        {range(days[0].day, days[6].day)}
      </T>
      <View style={s.totals}>
        {days.every(d => !d.rides.length && !d.planned.length) && (
          <T size={12} c={muted}>
            {days[6].day < date() ? 'No rides' : 'No workouts planned'}
          </T>
        )}
        {!!actual && (
          <T size={12} c={green} b>
            {duration(actual)} ridden
          </T>
        )}
        {!!remaining && (
          <T size={12} c={blue} b>
            {duration(remaining)} planned
          </T>
        )}
      </View>
    </View>
  );
}
type PreviewStore = ReturnType<typeof useSessionDrag>['preview'];
function Lift({
  preview,
  id,
  children,
}: {
  preview: PreviewStore;
  id: string;
  children: React.ReactNode;
}) {
  const lifted = useSyncExternalStore(
    preview.subscribe,
    () => preview.get()?.source.id === id,
  );
  return <View style={lifted && s.lifted}>{children}</View>;
}
function DayFrame({
  preview,
  day,
  children,
  onLayout,
}: {
  preview: PreviewStore;
  day: string;
  children: React.ReactNode;
  onLayout: React.ComponentProps<typeof View>['onLayout'];
}) {
  const highlighted = useSyncExternalStore(
    preview.subscribe,
    () => preview.get()?.target === day,
  );
  return (
    <View
      collapsable={false}
      style={highlighted && s.destination}
      onLayout={onLayout}
    >
      {children}
    </View>
  );
}
function DragLayer({
  preview,
  top,
}: {
  preview: PreviewStore;
  top: Animated.Value;
}) {
  const drag = useSyncExternalStore(preview.subscribe, preview.get);
  if (!drag) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[s.floating, { transform: [{ translateY: top }] }]}
    >
      <T b size={16} lines={1}>
        {drag.source.workout.name}
      </T>
      <T c={blue} size={13} lines={1}>
        {drag.target ? pretty(drag.target) : 'Drag to another day'}
      </T>
    </Animated.View>
  );
}
// Empty dates make up most of the seven-week window. A move should
// only update the date buttons whose appearance actually changed.
const DayButton = React.memo(function DayButton({
  day,
  planOn,
  isToday,
  empty,
  tint,
}: {
  day: string;
  planOn: Actions['planOn'];
  isToday: boolean;
  empty: boolean;
  tint: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={'Plan for ' + pretty(day)}
      onPress={() => planOn(day)}
      style={({ pressed }) => [
        empty ? s.emptyDay : s.rail,
        pressed && s.pressed,
      ]}
    >
      <View style={s.stamp}>
        <T c={tint} size={10} b fixed style={s.weekday}>
          {weekday(day).slice(0, 3).toUpperCase()}
        </T>
        <T display fixed c={tint} size={29} style={s.numeral}>
          {numeral(day)}
        </T>
        {isToday && <View style={s.todayMark} />}
      </View>
    </Pressable>
  );
});
type DayRowProps = Actions & {
  drag: ReturnType<typeof useSessionDrag>;
  data: Week['days'][number];
  ftp: number;
  today: string;
  selected: boolean;
  metrics: Map<string, Metrics>;
};
function DayRow({
  drag,
  data,
  ftp,
  today,
  selected,
  metrics,
  planOn,
  workout,
  recording,
}: DayRowProps) {
  const { day, rides, planned } = data,
    isToday = day === today,
    past = day < today,
    empty = !rides.length && !planned.length;
  const tint = empty ? muted : isToday || selected ? blue : white;
  const dateButton = (
    <DayButton
      day={day}
      planOn={planOn}
      isToday={isToday}
      empty={empty}
      tint={tint}
    />
  );
  if (empty) return dateButton;
  return (
    <View style={s.day}>
      {dateButton}
      <View style={s.items}>
        {planned.map(({ session, seconds, tss, intensity }) => {
          const w = session.workout;
          return (
            <Lift key={session.id} id={session.id} preview={drag.preview}>
              <Item
                name={w.name}
                state={past ? 'Not ridden' : 'Planned'}
                detail={
                  duration(seconds) +
                  '  ·  ' +
                  tss +
                  ' TSS  ·  ' +
                  intensity.toFixed(2) +
                  ' IF'
                }
                chart={
                  <Chart
                    mini
                    height={42}
                    f={ftp}
                    w={w}
                    accent={past ? muted : blue}
                  />
                }
                onHold={drag.pending ? undefined : e => drag.begin(session, e)}
                onPress={() => {
                  if (!drag.held.current && !drag.pending) workout(session);
                }}
              />
            </Lift>
          );
        })}
        {rides.map(r => {
          const m = metrics.get(r.id),
            avg = r.avg ?? m?.avg;
          const detail = [
            duration(r.seconds),
            avg != null ? avg + ' W avg' : '',
            m ? m.tss + ' TSS' : '',
          ]
            .filter(Boolean)
            .join('  ·  ');
          const color = r.sim ? muted : green;
          const status =
            r.status === 'Failed'
              ? 'Sync failed'
              : r.status === 'On device' || r.status === 'Queued'
              ? r.status
              : time(r.started);
          return (
            <Item
              key={r.id}
              name={r.name}
              state={r.sim ? 'Simulation' : 'Completed'}
              detail={detail}
              meta={status}
              failed={r.status === 'Failed'}
              chart={
                // Profiles load after the first layout. Keep the same height
                // so rides above the viewport cannot shift the current week.
                m ? (
                  <Profile metrics={m} ftp={r.ftp} color={color} />
                ) : (
                  <View style={s.profileSpace} />
                )
              }
              onPress={() => recording(r)}
            />
          );
        })}
      </View>
    </View>
  );
}

type AgendaProps = Selection &
  Actions & {
    plan: Plan;
    moveSession: (id: string, day: string) => Promise<void>;
    rides: Recording[];
    refresh: () => void;
    busy: boolean;
    fetchRide: (id: string) => Promise<{ samples: number[][] }>;
    cacheKey: string;
    online: boolean;
  };
// Only fetch missing power profiles near the visible week. Keep compact
// previews across launches without retaining full recordings in the calendar.
function useProfiles(
  visible: Recording[],
  cacheKey: string,
  fetchRide: AgendaProps['fetchRide'],
  online: boolean,
) {
  const [profiles, set] = useState(new Map<string, Metrics>());
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const entries = await Store.getItem(cacheKey);
      const cache = new Map<string, Metrics>(
        entries ? JSON.parse(entries) : [],
      );
      for (const r of visible)
        if (r.samples?.length) cache.set(r.id, rideMetrics(r.samples, r.ftp));
      if (cancelled) return;
      set(new Map(cache));
      if (!online) return;
      for (const r of visible) {
        if (cache.has(r.id)) continue;
        try {
          const { samples } = await fetchRide(r.id);
          if (cancelled) return;
          if (!samples?.length) continue;
          cache.set(r.id, rideMetrics(samples, r.ftp));
          set(new Map(cache));
        } catch {
          if (cancelled) return;
        }
      }
      if (!cancelled && visible.length)
        await Store.setItem(cacheKey, JSON.stringify([...cache].slice(-180)));
    }
    load().catch(() => {
      /* Ride names and recorded stats are still available offline. */
    });
    return () => {
      cancelled = true;
    };
  }, [visible, cacheKey, fetchRide, online]);
  return profiles;
}

export default function Agenda({
  day,
  select,
  plan,
  rides,
  busy,
  refresh,
  fetchRide,
  cacheKey,
  online,
  moveSession,
  ...actions
}: AgendaProps) {
  const [expanded, expand] = useState(false);
  const [revision, reset] = useState(0);
  const [highlight, highlightDate] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      expand(false);
      return true;
    });
    return () => listener.remove();
  }, [expanded]);
  const { width, height } = useWindowDimensions();
  const wide = width >= 920;
  const today = date(),
    first = monday(day);
  const [center, setCenter] = useState(first);
  const [cursor, setCursor] = useState(day);
  const cursorWeek = monday(cursor);
  const cursorEnd = add(cursorWeek, 6);
  const list = useRef<ScrollView>(null);
  const listKey = day + ':' + revision;
  const drag = useSessionDrag(list, listKey, moveSession);
  const { pending } = drag;
  const index = useMemo(
    () =>
      indexCalendar(
        pending ? withSessionDate(plan, pending.id, pending.date) : plan,
        rides,
      ),
    [plan, rides, pending],
  );
  // Keep three weeks on either side and reuse the rows still in view.
  const weeks = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        weekOf(index, add(center, (i - 3) * 7), today, plan.ftp),
      ),
    [index, center, today, plan.ftp],
  );
  const nearby = useMemo(() => {
    const from = add(center, -7),
      until = add(center, 21);
    return rides.filter(ride => {
      const d = date(new Date(ride.started));
      return d >= from && d < until;
    });
  }, [center, rides]);
  const profiles = useProfiles(nearby, cacheKey, fetchRide, online);
  const { rows } = drag;
  useLayoutEffect(() => {
    const start = weeks[0].days[0].day,
      end = weeks[6].days[6].day;
    for (const d of rows.keys()) if (d < start || d > end) rows.delete(d);
  }, [weeks, rows]);

  function jump(d: string, highlightSelection = false) {
    highlightDate(highlightSelection);
    select(d);
    setCursor(d);
    setCenter(monday(d));
    expand(false);
    reset(n => n + 1);
  }
  const picker = (
    <MonthPicker
      key={cursor + revision}
      day={cursor}
      select={d => jump(d, true)}
      index={index}
    />
  );

  // Position once per explicit jump. Leave the user's position alone on
  // background sync, preview loading, drag-and-drop and ordinary scrolling.
  const [positioned, setPositioned] = useState('');
  const [viewport, setViewport] = useState(0);
  const [heading, setHeading] = useState({ key: '', y: 0 });
  const [focus, setFocus] = useState({ key: '', y: 0, height: 0 });
  useLayoutEffect(() => {
    if (
      !viewport ||
      heading.key !== listKey ||
      focus.key !== listKey ||
      positioned === listKey
    )
      return;
    const y = Math.max(
      heading.y,
      Math.min(focus.y, focus.y + focus.height - viewport),
    );
    list.current?.scrollTo({ y, animated: false });
    setPositioned(listKey);
  }, [viewport, focus, heading, listKey, positioned]);

  // Android may continue a fling using the old scroll coordinates if we
  // prepend weeks during motion. Wait for the last scroll event and preserve
  // the offset within the top day even when the new weeks differ in height.
  const settling = useRef<ReturnType<typeof setTimeout>>(0);
  const anchor = useRef<{ day: string; delta: number } | null>(null);
  const scrolling = useRef(false);
  useLayoutEffect(() => {
    anchor.current = null;
    scrolling.current = false;
    return () => clearTimeout(settling.current);
  }, [listKey, expanded]);
  function followScroll(offset: number) {
    clearTimeout(settling.current);
    if (
      positioned !== listKey ||
      drag.source ||
      pending ||
      expanded ||
      anchor.current
    )
      return;
    let top = '',
      bottom = Infinity;
    for (const [d, row] of rows) {
      const end = row.y + row.height;
      if (end > offset + 1 && end < bottom) {
        top = d;
        bottom = end;
      }
    }
    if (!top) return;
    if (
      !scrolling.current &&
      (top < weeks[2].days[0].day || top >= weeks[5].days[0].day)
    ) {
      const delta = offset - rows.get(top)!.y;
      settling.current = setTimeout(() => {
        if (drag.source) return;
        anchor.current = { day: top, delta };
        setCenter(monday(top));
      }, 120);
    }
    if (
      top < cursorWeek ||
      top > cursorEnd ||
      top.slice(0, 7) > cursor.slice(0, 7)
    )
      setCursor(top);
  }
  const main = (
    <View style={css.grow}>
      <View style={s.toolbar}>
        {expanded && !wide ? (
          <ScrollView style={{ maxHeight: Math.max(140, height - 220) }}>
            {picker}
            <Pressable
              style={s.close}
              accessibilityRole="button"
              accessibilityLabel="Close month"
              onPress={() => expand(false)}
            >
              <ChevronUp color={muted} size={22} />
            </Pressable>
          </ScrollView>
        ) : (
          <Navigation
            unit="week"
            title={
              wide ? (
                <T b size={22}>
                  Training agenda
                </T>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Show month"
                  style={s.monthButton}
                  onPress={() => expand(true)}
                >
                  <T
                    size={width < 380 ? 19 : 22}
                    b
                    lines={1}
                    style={s.monthTitle}
                  >
                    {month(cursor)}
                  </T>
                  <ChevronDown size={17} color={muted} />
                </Pressable>
              )
            }
            shift={n => jump(add(cursorWeek, n * 7))}
            today={wide ? undefined : () => jump(today)}
          />
        )}
      </View>
      <View style={css.grow} {...drag.surfaceProps}>
        <ScrollView
          {...drag.scrollProps}
          style={positioned !== listKey && s.measuring}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          onScrollBeginDrag={() => {
            clearTimeout(settling.current);
            scrolling.current = true;
          }}
          onScrollEndDrag={e => {
            scrolling.current = false;
            followScroll(e.nativeEvent.contentOffset.y);
          }}
          onScroll={e => {
            drag.scrollProps.onScroll(e);
            followScroll(e.nativeEvent.contentOffset.y);
          }}
          ref={list}
          key={listKey}
          onLayout={e => setViewport(e.nativeEvent.layout.height)}
          refreshControl={
            <RefreshControl
              enabled={!pending}
              refreshing={busy && !pending}
              onRefresh={refresh}
              tintColor={blue}
            />
          }
          contentContainerStyle={s.list}
        >
          {weeks.map(week => (
            <React.Fragment key={week.days[0].day}>
              <WeekHeading
                week={week}
                onPosition={
                  week.days[0].day === first && positioned !== listKey
                    ? y => setHeading({ key: listKey, y })
                    : undefined
                }
              />
              {week.days.map(data => (
                <DayFrame
                  key={data.day}
                  day={data.day}
                  preview={drag.preview}
                  onLayout={e => {
                    const { y, height: rowHeight } = e.nativeEvent.layout;
                    drag.rows.set(data.day, { y, height: rowHeight });
                    if (anchor.current?.day === data.day) {
                      const offset = y + anchor.current.delta;
                      anchor.current = null;
                      list.current?.scrollTo({ y: offset, animated: false });
                    }
                    if (day === data.day && positioned !== listKey)
                      setFocus({ key: listKey, y, height: rowHeight });
                  }}
                >
                  <DayRow
                    {...actions}
                    drag={drag}
                    data={data}
                    ftp={plan.ftp}
                    metrics={profiles}
                    today={today}
                    selected={day === data.day && (day !== first || highlight)}
                  />
                </DayFrame>
              ))}
            </React.Fragment>
          ))}
        </ScrollView>
        <DragLayer preview={drag.preview} top={drag.top} />
      </View>
    </View>
  );
  return (
    <View style={s.wrap}>
      {wide && <ScrollView style={s.sidebar}>{picker}</ScrollView>}
      {main}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    width: '100%',
    maxWidth: 1150,
    alignSelf: 'center',
    flexDirection: 'row',
  },
  month: { gap: 6 },
  monthButton: { ...css.row, ...css.grow, minHeight: 44, gap: 5 },
  monthTitle: { flexShrink: 1 },
  totals: { ...css.row, gap: 12, flexWrap: 'wrap' },
  toolbar: { paddingHorizontal: 20, paddingBottom: 5 },
  sidebar: { width: 380, flexGrow: 0, paddingHorizontal: 24 },
  list: { paddingHorizontal: 20, paddingBottom: 24 },
  controls: { flexDirection: 'row', alignItems: 'center', marginRight: -10 },
  tap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 43,
    height: 44,
  },
  today: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  center: { textAlign: 'center', flex: 1 },
  cell: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    gap: 4,
  },
  dot: { height: 4, width: 4, borderRadius: 2 },
  marks: { height: 4, flexDirection: 'row', gap: 3 },
  close: { alignItems: 'center', justifyContent: 'center', minHeight: 40 },
  weekHeading: {
    ...css.space,
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 13,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
  },
  day: {
    flexDirection: 'row',
    gap: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
    paddingVertical: 10,
  },
  items: { flex: 1, gap: 8 },
  rail: { width: 44, borderRadius: 10 },
  stamp: { width: 44, alignItems: 'center', paddingTop: 1 },
  weekday: { letterSpacing: 0.8 },
  numeral: { lineHeight: 32 },
  todayMark: {
    position: 'absolute',
    top: 6,
    right: 0,
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: blue,
  },
  pressed: { backgroundColor: raised },
  emptyDay: {
    minHeight: 72,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
  },
  card: {
    borderRadius: 15,
    backgroundColor: panel,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
  },
  lifted: { opacity: 0.32 },
  destination: { backgroundColor: '#92baff42', borderRadius: 12 },
  floating: {
    position: 'absolute',
    top: 0,
    left: 75,
    right: 20,
    backgroundColor: raised,
    elevation: 4,
    borderWidth: 1,
    borderColor: blue,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: previewHeight,
    justifyContent: 'center',
    gap: 3,
  },
  completed: {
    backgroundColor: completedPanel,
    borderColor: '#36554e',
  },
  check: {
    backgroundColor: green,
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileSpace: { height: 42 },
  measuring: { opacity: 0 },
});
