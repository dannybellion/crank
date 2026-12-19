import Store from '@react-native-async-storage/async-storage';
import React, { useState, useEffect, useMemo } from 'react';
import {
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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Play,
} from 'lucide-react-native';
import Svg, { Path, Defs, LinearGradient, Stop } from 'react-native-svg';
import {
  T,
  css,
  label,
  identity,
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
    <View style={{ gap: 6 }}>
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
  color,
  detail,
  onPress,
  chart,
  complete = false,
  meta,
  failed = false,
}: {
  name: string;
  state: string;
  color: string;
  detail: string;
  onPress: () => void;
  chart?: React.ReactNode;
  complete?: boolean;
  meta?: string;
  failed?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[state, name, detail, meta]
        .filter(Boolean)
        .join(' · ')}
      onPress={onPress}
      style={({ pressed }) => [s.card, pressed && { backgroundColor: raised }]}
    >
      <View style={css.space}>
        <View style={[css.row, { gap: 5, flex: 1 }]}>
          {complete && <Check size={15} strokeWidth={2.5} color={color} />}
          {label(state, color)}
          {!!meta && (
            <T
              c={failed ? danger : muted}
              size={12}
              lines={1}
              style={{ flexShrink: 1 }}
            >
              {' '}
              · {meta}
            </T>
          )}
        </View>
        {complete || color === muted ? (
          <ChevronRight size={17} color={muted} />
        ) : (
          <Play size={14} color={blue} fill={blue} />
        )}
      </View>
      <T size={19} b lines={2}>
        {name}
      </T>
      <T c={muted} size={13}>
        {detail}
      </T>
      {chart}
    </Pressable>
  );
}

function WeekHeading({ week }: { week: Week }) {
  const { days, actual, remaining } = week;
  return (
    <View style={s.weekHeading}>
      {label(range(days[0].day, days[6].day))}
      <View style={[css.row, { gap: 12, flexWrap: 'wrap' }]}>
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
type DayRowProps = Actions & {
  data: Week['days'][number];
  ftp: number;
  today: string;
  selected: boolean;
  metrics: Map<string, Metrics>;
};
function DayRow({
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
  const tint = isToday || selected ? blue : past ? muted : white;
  const addRide = () => planOn(day),
    a11y = 'Plan for ' + pretty(day);
  if (empty && !isToday && !selected)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={a11y}
        onPress={addRide}
        style={({ pressed }) => [
          s.quietDay,
          pressed && { backgroundColor: panel },
        ]}
      >
        <T c={muted} b size={15} style={{ width: 43, textAlign: 'center' }}>
          {numeral(day)}
        </T>
        <T c={muted} size={14} style={css.grow}>
          {parse(day).toLocaleDateString('en-GB', { weekday: 'long' })}
        </T>
        <Plus size={18} color={muted} />
      </Pressable>
    );
  return (
    <View style={s.day}>
      <View style={s.rail}>
        <T c={tint} size={10} b fixed style={{ letterSpacing: 0.8 }}>
          {isToday ? 'TODAY' : weekday(day).toUpperCase()}
        </T>
        <T display fixed c={tint} size={29} style={{ lineHeight: 32 }}>
          {numeral(day)}
        </T>
        {!empty && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={a11y}
            style={s.tap}
            onPress={addRide}
          >
            <Plus size={19} color={muted} />
          </Pressable>
        )}
      </View>
      <View style={{ flex: 1, gap: 8 }}>
        {planned.map(({ session, seconds, tss, intensity }) => {
          const w = session.workout;
          const { color } = identity(w, ftp);
          return (
            <Item
              key={session.id}
              name={w.name}
              state={past ? 'Not ridden' : 'Planned'}
              color={past ? muted : blue}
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
                  accent={past ? muted : color}
                />
              }
              onPress={() => workout(session)}
            />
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
              complete
              name={r.name}
              color={color}
              state={r.sim ? 'Simulation' : 'Completed'}
              detail={detail}
              meta={status}
              failed={r.status === 'Failed'}
              chart={m && <Profile metrics={m} ftp={r.ftp} color={color} />}
              onPress={() => recording(r)}
            />
          );
        })}
        {empty && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={a11y}
            onPress={addRide}
            style={({ pressed }) => [
              s.empty,
              pressed && { backgroundColor: raised },
            ]}
          >
            <T c={blue} size={14} b>
              Plan a ride
            </T>
            <Plus size={19} color={blue} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

type AgendaProps = Selection &
  Actions & {
    plan: Plan;
    rides: Recording[];
    refresh: () => void;
    busy: boolean;
    fetchRide: (id: string) => Promise<{ samples: number[][] }>;
    cacheKey: string;
    online: boolean;
  };
// Only fetch missing power profiles for the displayed fortnight. Keep compact
// previews across launches without retaining full recordings in the calendar.
function useProfiles(
  weeks: Week[],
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
      const visible = weeks.flatMap(w => w.days.flatMap(d => d.rides));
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
  }, [weeks, cacheKey, fetchRide, online]);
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
  ...actions
}: AgendaProps) {
  const [expanded, expand] = useState(false);
  const [unfolded, unfold] = useState(false);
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
  const index = useMemo(() => indexCalendar(plan, rides), [plan, rides]);
  const weeks = useMemo(
    () =>
      [first, add(first, 7)].map(start =>
        weekOf(index, start, today, plan.ftp),
      ),
    [index, first, today, plan.ftp],
  );
  const profiles = useProfiles(weeks, cacheKey, fetchRide, online);
  function jump(d: string, highlightSelection = false) {
    highlightDate(highlightSelection);
    select(d);
    expand(false);
    unfold(false);
    reset(n => n + 1);
  }
  const picker = (
    <MonthPicker
      key={day + revision}
      day={day}
      select={d => jump(d, true)}
      index={index}
    />
  );
  // Keep a neighbouring ride in view. Longer runs of previous dates
  // expand in place so selecting Today never lands halfway through a row.
  const earlier = weeks[0].days.filter(d => d.day < day);
  const last = earlier[earlier.length - 1];
  const before =
    last && (last.rides.length || last.planned.length)
      ? earlier.slice(0, -1)
      : earlier;
  const hidden = !unfolded && before.length >= 2 ? before : [];
  const entries = hidden.reduce(
    (n, d) => n + d.planned.length + d.rides.length,
    0,
  );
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
                  style={[css.row, css.grow, { minHeight: 44, gap: 5 }]}
                  onPress={() => expand(true)}
                >
                  <T
                    size={width < 380 ? 19 : 22}
                    b
                    lines={1}
                    style={{ flexShrink: 1 }}
                  >
                    {month(day)}
                  </T>
                  <ChevronDown size={17} color={muted} />
                </Pressable>
              )
            }
            shift={n => jump(add(first, n * 7))}
            today={wide ? undefined : () => jump(today)}
          />
        )}
      </View>
      <ScrollView
        key={day + ':' + revision}
        refreshControl={
          <RefreshControl
            refreshing={busy}
            onRefresh={refresh}
            tintColor={blue}
          />
        }
        contentContainerStyle={s.list}
      >
        {weeks.map((week, i) => (
          <React.Fragment key={week.days[0].day}>
            <WeekHeading week={week} />
            {i === 0 && hidden.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Show earlier days"
                onPress={() => unfold(true)}
                style={s.fold}
              >
                <T c={muted} size={13}>
                  {range(first, hidden[hidden.length - 1].day)}
                  {entries
                    ? '  ·  ' +
                      entries +
                      (entries === 1 ? ' workout' : ' workouts')
                    : ''}
                </T>
                <View style={css.row}>
                  <T c={blue} size={13} b>
                    Show days
                  </T>
                  <ChevronDown color={blue} size={16} />
                </View>
              </Pressable>
            )}
            {week.days.map((data, j) =>
              i === 0 && j < hidden.length ? null : (
                <DayRow
                  key={data.day}
                  {...actions}
                  data={data}
                  ftp={plan.ftp}
                  metrics={profiles}
                  today={today}
                  selected={day === data.day && (day !== first || highlight)}
                />
              ),
            )}
          </React.Fragment>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show following weeks"
          style={s.next}
          onPress={() => jump(add(first, 14))}
        >
          <T b c={blue}>
            Following weeks
          </T>
          <ChevronRight size={17} color={blue} />
        </Pressable>
      </ScrollView>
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
  rail: { width: 43, alignItems: 'center', paddingTop: 1 },
  empty: {
    backgroundColor: '#202a39',
    ...css.space,
    flex: 1,
    minHeight: 46,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 12,
  },
  quietDay: {
    ...css.row,
    gap: 11,
    minHeight: 49,
    paddingRight: 12,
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
  fold: {
    ...css.space,
    height: 46,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
  },
  next: { ...css.row, justifyContent: 'center', minHeight: 60 },
});
