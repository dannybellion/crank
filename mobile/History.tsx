import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, View } from 'react-native';
import Store from '@react-native-async-storage/async-storage';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  T,
  bg,
  css,
  edge,
  fitness as fitnessBlue,
  green,
  heart,
  lime,
  muted,
  panel,
  threshold,
  violet,
  vo2,
  white,
} from './Edition';
import { add, date, duration, parse, Recording } from './calendar';
import { HardKind, hardKinds } from './analysis';
import { ChevronRight } from 'lucide-react-native';
import {
  axis,
  bestEfforts,
  Best,
  daysUntil,
  fitnessByDay,
  lastFive,
  Measured,
  measure,
  PastRide,
  pastRides,
  spans,
} from './pastRides';

const ranges = {
  '6W': { days: 42, name: '6 weeks' },
  '3M': { days: 91, name: '3 months' },
  '1Y': { days: 364, name: '12 months' },
};
type Range = keyof typeof ranges;
// Kept by the app so that opening a ride and coming back doesn't lose the place.
// At most one thing is picked: a ride on the top chart, a ride's hard efforts, or
// a duration on the power curve.
export type HistoryView = {
  range: Range;
  ride?: string;
  hard?: { ride: string; kind: HardKind };
  span?: number;
};
type Props = {
  rides: Recording[];
  fetchRide: (id: string) => Promise<{ samples: number[][] }>;
  cacheKey: string;
  open: (ride: Recording) => void;
  view: HistoryView;
  setView: (view: HistoryView) => void;
};
const short = (day: string) =>
  parse(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const span = (s: number) =>
  s < 60 ? s + ' sec' : s < 3600 ? s / 60 + ' min' : '1 hour';

// Each recording is only downloaded once. The figures are kept on the phone.
function useMeasured({
  rides,
  fetchRide,
  cacheKey,
}: Pick<Props, 'rides' | 'fetchRide' | 'cacheKey'>) {
  const [measured, set] = useState(new Map<string, Measured>());
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const saved = new Map<string, Measured>(
        JSON.parse((await Store.getItem(cacheKey)) || '[]'),
      );
      if (cancelled) return;
      set(new Map(saved));
      const missing = rides.filter(
        r =>
          !r.sim &&
          r.status !== 'Simulation' &&
          // Earlier versions didn't keep every figure.
          !saved.get(r.id)?.hard,
      );
      let failures = 0;
      for (const [i, r] of missing.entries()) {
        try {
          const rows: number[][] = r.samples ?? (await fetchRide(r.id)).samples;
          if (cancelled) return;
          if (rows?.length) saved.set(r.id, measure(rows, r.ftp));
        } catch {
          if (++failures === 3) break;
        }
        if (i % 10 === 9) set(new Map(saved));
      }
      if (cancelled || !missing.length) return;
      set(new Map(saved));
      await Store.setItem(cacheKey, JSON.stringify([...saved]));
    }
    load()
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [rides, fetchRide, cacheKey]);
  return { measured, loading };
}

type ScrubPick = (at: { x: number; y: number; dragging: boolean }) => void;
// Tap or drag sideways to pick a point. Dragging up or down still scrolls.
// `y` is where the touch began, so that a drag stays on the line it started on.
function Scrub({
  label,
  value,
  onPick,
  onStep,
  children,
}: {
  label: string;
  value: string;
  onPick: ScrubPick;
  onStep: (n: number) => void;
  children: React.ReactNode;
}) {
  const pick = useRef(onPick);
  pick.current = onPick;
  const y = useRef(0);
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: e => {
        y.current = e.nativeEvent.locationY;
      },
      onPanResponderMove: e =>
        pick.current({
          x: e.nativeEvent.locationX,
          y: y.current,
          dragging: true,
        }),
      onPanResponderTerminationRequest: () => false,
    }),
  ).current;
  return (
    <View {...pan.panHandlers}>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e =>
          onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)
        }
        onPress={({ nativeEvent: e }) =>
          onPick({ x: e.locationX, y: e.locationY, dragging: false })
        }
      >
        <View pointerEvents="none">{children}</View>
      </Pressable>
    </View>
  );
}

// Sits over the heading of a chart, so it never hides the lines or the finger.
function Callout({
  ride,
  stats,
  x,
  width,
  open,
}: {
  ride: PastRide;
  stats: [name: string, value: string, color?: string][];
  x: number;
  width: number;
  open: Props['open'];
}) {
  const size = Math.min(width, 304);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${ride.name}, ${short(ride.day)}`}
      onPress={() => open(ride.recording)}
      style={({ pressed }) => ({
        position: 'absolute',
        bottom: 0,
        left: Math.max(0, Math.min(width - size, x - size / 2)),
        width: size,
        gap: 7,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: '#3a424e',
        backgroundColor: pressed ? edge : panel,
      })}
    >
      <View style={{ ...css.row, gap: 6 }}>
        <T b size={13} lines={1} style={{ flexShrink: 1 }}>
          {ride.name}
        </T>
        <T size={12} c={muted} style={{ flexGrow: 1 }}>
          {short(ride.day)}
        </T>
        <ChevronRight size={15} color={muted} />
      </View>
      <View style={css.space}>
        {stats.map(([name, value, color]) => (
          <View key={name}>
            <T size={11} c={muted}>
              {name}
            </T>
            <T b size={16} c={color}>
              {value}
            </T>
          </View>
        ))}
      </View>
    </Pressable>
  );
}

function Key({ color, name }: { color: string; name: string }) {
  return (
    <View style={{ ...css.row, gap: 5 }}>
      <View
        style={{
          width: 10,
          height: 3,
          borderRadius: 2,
          backgroundColor: color,
        }}
      />
      <T size={12} c={muted}>
        {name}
      </T>
    </View>
  );
}

const path = (points: number[][]) =>
  points
    .map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1))
    .join('');

const gutter = 44;
function Axis({
  marks,
  color = muted,
  side = 'right',
}: {
  marks: { y: number; name: string }[];
  color?: string;
  side?: 'left' | 'right';
}) {
  return marks.map(({ y, name }) => (
    <T
      key={name}
      size={11}
      c={color}
      fixed
      style={{ position: 'absolute', [side]: 0, top: y - 8 }}
    >
      {name}
    </T>
  ));
}
function Dates({ days, left = 0 }: { days: string[]; left?: number }) {
  return (
    <View
      style={{
        ...css.space,
        marginTop: 5,
        marginLeft: left,
        marginRight: gutter - 4,
      }}
    >
      {[
        short(days[0]),
        short(days[Math.floor((days.length - 1) / 2)]),
        'Today',
      ].map((name, i) => (
        <T key={i} size={11} c={muted}>
          {name}
        </T>
      ))}
    </View>
  );
}
function across(days: string[], width: number, left = 0) {
  const position = new Map(days.map((d, i) => [d, i]));
  return (day: string) =>
    left +
    7 +
    ((position.get(day) ?? 0) / (days.length - 1)) *
      (width - left - gutter - 14);
}
const dot = (days: string[]) => (days.length > 200 ? 1.7 : 3);
const chartHeight = 280;
// Fitness is read from the left and efficiency from the right.
const leftGutter = 26;
type TimelineProps = {
  days: string[];
  fitness: number[];
  steady: PastRide[];
  trend: Map<string, number>;
  width: number;
};
function scales({ days, fitness, steady, width }: TimelineProps) {
  const top = 10,
    bottom = chartHeight - 1;
  const scale = (marks: number[]) => (v: number) =>
    bottom - ((v - marks[0]) / (marks[4] - marks[0])) * (bottom - top);
  const levels = axis(fitness, 0.15, steady.length ? 0.5 : 1);
  const hundredths = steady.length
    ? axis(
        steady.map(r => r.ef! * 100),
        0.52,
        0.97,
        // Making room for fitness can take the marks below zero. Those go unnamed.
        -Infinity,
      )
    : [];
  const fit = scale(levels),
    percent = scale(hundredths);
  return {
    at: across(days, width, leftGutter),
    fit,
    ef: (v: number) => percent(v * 100),
    // Efficiency is always above this and fitness below it.
    between: bottom - 0.51 * (bottom - top),
    levels: levels.map(n => ({ y: fit(n), name: String(n) })),
    efficiencies: hundredths
      .filter(n => n >= 0)
      .map(n => ({
        y: percent(n),
        name: (n / 100).toFixed(2),
      })),
  };
}
const Timeline = React.memo(function Timeline(props: TimelineProps) {
  const { days, fitness, steady, trend, width } = props;
  const { at, fit, ef, levels, efficiencies } = scales(props);
  const line = path(fitness.map((v, i) => [at(days[i]), fit(v)]));
  const smooth = steady.flatMap(r => {
    const v = trend.get(r.id);
    return v == null ? [] : [[at(r.day), ef(v)]];
  });
  return (
    <>
      <Svg width={width} height={chartHeight}>
        <Defs>
          <LinearGradient id="fitness" x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={fitnessBlue} stopOpacity={0.42} />
            <Stop offset="1" stopColor={fitnessBlue} stopOpacity={0.03} />
          </LinearGradient>
        </Defs>
        {levels.map(({ y }) => (
          <Line
            key={y}
            x1={leftGutter}
            x2={width - gutter + 4}
            y1={y}
            y2={y}
            stroke={edge}
            strokeOpacity={0.7}
          />
        ))}
        <Path
          d={`${line}L${at(days[days.length - 1])} ${chartHeight}L${at(
            days[0],
          )} ${chartHeight}Z`}
          fill="url(#fitness)"
        />
        <Path
          d={line}
          fill="none"
          stroke={fitnessBlue}
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
        {smooth.length > 1 && (
          <Path
            d={path(smooth)}
            fill="none"
            stroke={violet}
            strokeWidth={1.8}
            strokeOpacity={0.6}
            strokeLinejoin="round"
          />
        )}
        {steady.map(r => (
          <Circle
            key={r.id}
            cx={at(r.day)}
            cy={ef(r.ef!)}
            r={dot(days)}
            fill={violet}
          />
        ))}
      </Svg>
      <Axis marks={efficiencies} color={violet} />
      <Axis marks={levels} color={fitnessBlue} side="left" />
    </>
  );
});

const hardHeight = 190;
const kinds: { kind: HardKind; name: string; color: string }[] = [
  { kind: 'vo2', name: 'VO2', color: vo2 },
  { kind: 'threshold', name: 'Threshold', color: threshold },
];
type HardProps = {
  days: string[];
  rides: PastRide[];
  trends: Record<HardKind, Map<string, number>>;
  width: number;
};
function hardScales({ days, rides, width }: HardProps) {
  const marks = axis(
    rides.flatMap(r => kinds.flatMap(k => r.hard?.[k.kind]?.score ?? [])),
    0.06,
    0.94,
  );
  const y = (w: number) =>
    hardHeight -
    1 -
    ((w - marks[0]) / (marks[4] - marks[0])) * (hardHeight - 11);
  return { at: across(days, width), y, marks };
}
const HardEfforts = React.memo(function HardEfforts(props: HardProps) {
  const { days, rides, trends, width } = props;
  const { at, y, marks } = hardScales(props);
  return (
    <>
      <Svg width={width} height={hardHeight}>
        {marks.map(w => (
          <Line
            key={w}
            x2={width - gutter + 4}
            y1={y(w)}
            y2={y(w)}
            stroke={edge}
            strokeOpacity={0.7}
          />
        ))}
        {kinds.map(({ kind, color }) => {
          const smooth = rides.flatMap(r => {
            const v = trends[kind].get(r.id);
            return v == null ? [] : [[at(r.day), y(v)]];
          });
          return (
            <React.Fragment key={kind}>
              {smooth.length > 1 && (
                <Path
                  d={path(smooth)}
                  fill="none"
                  stroke={color}
                  strokeWidth={1.8}
                  strokeOpacity={0.6}
                  strokeLinejoin="round"
                />
              )}
              {rides.map(r => {
                const hard = r.hard?.[kind];
                return (
                  hard && (
                    <Circle
                      key={r.id}
                      cx={at(r.day)}
                      cy={y(hard.score)}
                      r={dot(days)}
                      fill={color}
                    />
                  )
                );
              })}
            </React.Fragment>
          );
        })}
      </Svg>
      <Axis marks={marks.map(w => ({ y: y(w), name: w + ' W' }))} />
    </>
  );
});

const curveHeight = 200;
function PowerCurve({
  now,
  before,
  picked,
  width,
}: {
  now: Best[];
  before: Best[];
  picked?: number;
  width: number;
}) {
  const watts = [...now, ...before].flatMap(b => (b ? [b.watts] : []));
  const top = Math.ceil(Math.max(...watts) / 50) * 50,
    floor = Math.max(0, Math.floor(Math.min(...watts) / 50) * 50 - 50);
  const x = (i: number) => curveX(i, width);
  const y = (w: number) =>
    curveHeight - 4 - ((w - floor) / (top - floor)) * (curveHeight - 14);
  const step = [50, 100, 200, 400].find(n => (top - floor) / n <= 5) ?? 800;
  const grid: number[] = [];
  for (let w = floor + step; w <= top; w += step) grid.push(w);
  // Shade the gap between the curves, splitting it where they cross.
  const gaps: { points: number[][]; gain: boolean }[] = [];
  for (let i = 1; i < spans.length; i++) {
    const [a, b, c, d] = [now[i - 1], now[i], before[i], before[i - 1]].map(
      p => p?.watts,
    );
    if (a == null || b == null || c == null || d == null) continue;
    const first = a - d,
      last = b - c;
    const start = [
        [x(i - 1), y(a)],
        [x(i - 1), y(d)],
      ],
      end = [
        [x(i), y(c)],
        [x(i), y(b)],
      ];
    if (first * last < 0) {
      const k = first / (first - last);
      const cross = [x(i - 1) + (x(i) - x(i - 1)) * k, y(a + (b - a) * k)];
      gaps.push({ points: [...start, cross], gain: first > 0 });
      gaps.push({ points: [...end, cross], gain: last > 0 });
    } else if (first || last)
      gaps.push({ points: [...start, ...end], gain: first + last > 0 });
  }
  const line = (values: Best[], color: string, thickness: number) => (
    <Path
      d={path(values.flatMap((b, i) => (b ? [[x(i), y(b.watts)]] : [])))}
      stroke={color}
      strokeWidth={thickness}
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    />
  );
  const mark = picked != null && now[picked];
  return (
    <View>
      <Svg width={width} height={curveHeight}>
        {grid.map(w => (
          <Line
            key={w}
            x2={width - gutter + 4}
            y1={y(w)}
            y2={y(w)}
            stroke={edge}
            strokeOpacity={0.7}
          />
        ))}
        {gaps.map(({ points, gain }, i) => (
          <Polygon
            key={i}
            points={points.map(p => p.join(',')).join(' ')}
            fill={gain ? green : heart}
            opacity={0.36}
          />
        ))}
        {line(before, '#7d8796', 1.6)}
        {line(now, lime, 2.6)}
        {mark && (
          <>
            <Line
              x1={x(picked)}
              x2={x(picked)}
              y2={curveHeight}
              stroke={white}
              strokeOpacity={0.6}
              strokeDasharray="3 4"
            />
            <Circle
              cx={x(picked)}
              cy={y(mark.watts)}
              r={5.5}
              fill={lime}
              stroke={bg}
              strokeWidth={2}
            />
          </>
        )}
      </Svg>
      <Axis marks={grid.map(w => ({ y: y(w), name: w + ' W' }))} />
      <View style={{ height: 20 }}>
        {(
          [
            [15, '15s'],
            [60, '1m'],
            [300, '5m'],
            [1200, '20m'],
            [3600, '1h'],
          ] as const
        ).map(([s, name]) => (
          <T
            key={s}
            size={11}
            c={muted}
            fixed
            style={{
              position: 'absolute',
              top: 4,
              width: 40,
              left: s === 15 ? 0 : x(spans.indexOf(s)) - 20,
              textAlign: s === 15 ? 'left' : 'center',
            }}
          >
            {name}
          </T>
        ))}
      </View>
    </View>
  );
}
const curveX = (i: number, width: number) =>
  7 +
  (Math.log(spans[i] / spans[0]) /
    Math.log(spans[spans.length - 1] / spans[0])) *
    (width - gutter - 14);
function Shape({ watts }: { watts?: number[] }) {
  const peak = Math.max(1, ...(watts ?? []));
  return (
    <View style={{ width: 60, height: 30 }} pointerEvents="none">
      {watts && (
        <Svg width={60} height={30}>
          {watts.map((w, i) => {
            const h = Math.max(1, (w / peak) * 29);
            return (
              <Rect
                key={i}
                x={(i * 60) / watts.length}
                width={60 / watts.length + 0.2}
                y={30 - h}
                height={h}
                fill={fitnessBlue}
                fillOpacity={0.85}
              />
            );
          })}
        </Svg>
      )}
    </View>
  );
}

function Row({ ride, open }: { ride: PastRide; open: Props['open'] }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => open(ride.recording)}
      style={({ pressed }) => ({
        ...css.row,
        gap: 14,
        paddingVertical: 12,
        borderTopWidth: 1,
        borderColor: edge,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Shape watts={ride.shape} />
      <View style={{ ...css.grow, gap: 2 }}>
        <T b lines={1}>
          {ride.name}
        </T>
        <T size={12} c={muted}>
          {parse(ride.day).toLocaleDateString('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          })}
        </T>
      </View>
      <T b>{duration(Math.round(ride.seconds / 60) * 60)}</T>
    </Pressable>
  );
}

export default function History(props: Props) {
  const { rides: recordings, open, view, setView } = props;
  const { measured, loading } = useMeasured(props);
  const { range } = view;
  // Picking on one chart clears the others. Picking nothing clears them all.
  const pick = (picked: Omit<HistoryView, 'range'> = {}) =>
    setView({ range, ...picked });
  const [width, setWidth] = useState(0);
  const today = date();
  const rides = useMemo(
    () => pastRides(recordings, measured),
    [recordings, measured],
  );
  const first = rides[0]?.day ?? today;
  const all = useMemo(() => {
    // Always leave a fortnight, so that the first few rides make a chart.
    const age = Math.round((+parse(today) - +parse(first)) / 86400000);
    const days = daysUntil(today, Math.max(14, age + 1));
    return {
      days,
      fitness: fitnessByDay(days, rides),
      trend: lastFive(rides, r => r.ef),
      hard: {
        threshold: lastFive(rides, r => r.hard?.threshold?.score),
        vo2: lastFive(rides, r => r.hard?.vo2?.score),
      },
    };
  }, [today, first, rides]);
  const count = ranges[range].days;
  const shown = useMemo(() => {
    const days = all.days.slice(-count);
    return {
      days,
      rides: rides.filter(r => r.day >= days[0] && r.day <= today),
    };
  }, [all, rides, count, today]);
  const timeline = useMemo(
    () => ({
      days: shown.days,
      fitness: all.fitness.slice(-count),
      steady: shown.rides.filter(r => r.ef != null),
      trend: all.trend,
      width,
    }),
    [all, shown, count, width],
  );
  const { days, fitness, steady } = timeline;
  const efforts = useMemo(
    () => ({
      days: shown.days,
      rides: shown.rides.filter(r => r.hard?.threshold || r.hard?.vo2),
      trends: all.hard,
      width,
    }),
    [all, shown, width],
  );
  const { now, before } = useMemo(
    () => ({
      now: bestEfforts(rides, add(today, 1 - count), today),
      before: bestEfforts(rides, add(today, 1 - 2 * count), add(today, -count)),
    }),
    [rides, today, count],
  );
  const week = rides
    .filter(r => r.day > add(today, -7) && r.day <= today)
    .reverse();
  const ride = shown.rides.find(r => r.id === view.ride);
  // With nothing picked, the figures and markers are the latest ones.
  const day = ride?.day ?? today;
  const efficient = ride
    ? ride.ef != null
      ? ride
      : undefined
    : steady[steady.length - 1];
  const { at, fit, ef, between } = scales(timeline);
  // On the efficiency line only its own rides can be picked.
  const pickRide = ({ x, y, dragging }: Parameters<ScrubPick>[0]) => {
    const choices = steady.length && y < between ? steady : shown.rides;
    const gap = (r: PastRide) => Math.abs(at(r.day) - x);
    const near = choices.reduce<PastRide | undefined>(
      (n, r) =>
        !n || gap(r) < gap(n) || (gap(r) === gap(n) && r.load > n.load) ? r : n,
      undefined,
    );
    if (dragging) near && near !== ride && pick({ ride: near.id });
    else if (near && near !== ride && gap(near) < 28) pick({ ride: near.id });
    else pick();
  };
  const stepRide = (n: number) => {
    const i = ride ? shown.rides.indexOf(ride) + n : shown.rides.length - 1;
    if (shown.rides[i]) pick({ ride: shown.rides[i].id });
  };
  const hard = hardScales(efforts);
  const dots = efforts.rides.flatMap(r =>
    kinds.flatMap(k => {
      const figures = r.hard![k.kind];
      return figures
        ? [
            {
              ...k,
              ...figures,
              ride: r,
              x: hard.at(r.day),
              y: hard.y(figures.score),
            },
          ]
        : [];
    }),
  );
  const latest = kinds.flatMap(k =>
    dots.filter(d => d.kind === k.kind).slice(-1),
  );
  const pickedDot = dots.find(
    d => d.ride.id === view.hard?.ride && d.kind === view.hard.kind,
  );
  const pickDot = (d: (typeof dots)[number]) =>
    pick({ hard: { ride: d.ride.id, kind: d.kind } });
  const pickHard = ({ x, y, dragging }: Parameters<ScrubPick>[0]) => {
    // Mostly the day. The height tells apart two dots close together.
    const gap = (d: (typeof dots)[number]) =>
      Math.abs(d.x - x) + Math.abs(d.y - y) / 4;
    const near = dots.reduce((n, d) => (gap(d) < gap(n) ? d : n));
    if (dragging) near !== pickedDot && pickDot(near);
    else if (near !== pickedDot && Math.abs(near.x - x) < 28) pickDot(near);
    else pick();
  };
  const reached = spans.map((_, i) => i).filter(i => now[i]);
  const pickSpan = ({ x, dragging }: Parameters<ScrubPick>[0]) => {
    const gap = (i: number) => Math.abs(curveX(i, width) - x);
    const near = reached.reduce((n, i) => (gap(i) < gap(n) ? i : n));
    if (dragging) near !== view.span && pick({ span: near });
    else if (near !== view.span && gap(near) < 28) pick({ span: near });
    else pick();
  };
  const effort = view.span != null ? now[view.span] : null,
    past = view.span != null ? before[view.span] : null;
  const gain = effort && past ? effort.watts - past.watts : 0;
  const title = (
    <View style={css.space}>
      <T size={29} b>
        History
      </T>
      <View
        style={{
          flexDirection: 'row',
          backgroundColor: panel,
          borderRadius: 11,
          padding: 3,
        }}
      >
        {(Object.keys(ranges) as Range[]).map(r => (
          <Pressable
            key={r}
            accessibilityRole="button"
            accessibilityLabel={'Last ' + ranges[r].name}
            accessibilityState={{ selected: r === range }}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => setView({ range: r })}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 9,
              backgroundColor: r === range ? edge : undefined,
            }}
          >
            <T b size={13} c={r === range ? white : muted}>
              {r}
            </T>
          </Pressable>
        ))}
      </View>
    </View>
  );
  const missing = rides.filter(r => !measured.has(r.id)).length;
  if (!rides.length || (loading && !measured.size))
    return (
      <>
        {title}
        <T c={muted}>
          {rides.length
            ? 'Loading your rides…'
            : 'Your fitness and power will build up here as you ride.'}
        </T>
      </>
    );
  return (
    // Tapping anywhere else puts the charts back as they were.
    <Pressable
      accessible={false}
      onPress={() => pick()}
      style={{ gap: 16, marginHorizontal: -20, paddingHorizontal: 20 }}
    >
      {title}
      <View
        style={{ gap: 10 }}
        onLayout={e => setWidth(Math.floor(e.nativeEvent.layout.width))}
      >
        <View style={{ flexDirection: 'row', gap: 36 }}>
          <View>
            <Key color={fitnessBlue} name="Fitness" />
            <T display strong size={54}>
              {Math.round(fitness[fitness.length - 1])}
            </T>
          </View>
          {steady.length > 0 && (
            <View>
              <Key color={violet} name="Efficiency" />
              <View
                style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}
              >
                <T display strong size={54}>
                  {steady[steady.length - 1].ef!.toFixed(2)}
                </T>
                <T size={13} c={muted}>
                  W/bpm
                </T>
              </View>
            </View>
          )}
          {ride && (
            <Callout
              ride={ride}
              x={at(ride.day)}
              width={width}
              open={open}
              stats={[
                ['Normalised', ride.np == null ? '—' : ride.np + ' W'],
                ['Heart rate', ride.hr ? ride.hr + ' bpm' : '—'],
                ['Time', duration(Math.round(ride.seconds / 60) * 60)],
                ...(ride.ef == null
                  ? []
                  : [['Efficiency', ride.ef.toFixed(2)] as [string, string]]),
              ]}
            />
          )}
        </View>
        {width > 0 && (
          <Scrub
            label="Fitness and efficiency over time"
            value={
              ride
                ? `${ride.name}, ${short(ride.day)}`
                : `Fitness ${Math.round(fitness[fitness.length - 1])}`
            }
            onPick={pickRide}
            onStep={stepRide}
          >
            <Timeline {...timeline} />
            <Svg
              width={width}
              height={chartHeight}
              style={{ position: 'absolute' }}
            >
              {ride && (
                <Line
                  x1={at(day)}
                  x2={at(day)}
                  y2={chartHeight}
                  stroke={white}
                  strokeOpacity={0.6}
                  strokeDasharray="3 4"
                />
              )}
              <Circle
                cx={at(day)}
                cy={fit(fitness[days.indexOf(day)])}
                r={5.5}
                fill={fitnessBlue}
                stroke={bg}
                strokeWidth={2}
              />
              {efficient && (
                <Circle
                  cx={at(efficient.day)}
                  cy={ef(efficient.ef!)}
                  r={5}
                  fill={violet}
                  stroke={bg}
                  strokeWidth={2}
                />
              )}
            </Svg>
            <Dates days={days} left={leftGutter} />
          </Scrub>
        )}
      </View>
      {dots.length > 0 && width > 0 && (
        <View style={{ gap: 10, marginTop: 12 }}>
          <View style={{ gap: 8 }}>
            <T b size={17}>
              Hard efforts
            </T>
            <View style={{ flexDirection: 'row', gap: 36 }}>
              {latest.map(d => (
                <View key={d.kind}>
                  <Key color={d.color} name={d.name} />
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'baseline',
                      gap: 5,
                    }}
                  >
                    <T display strong size={36}>
                      {Math.round(d.score)}
                    </T>
                    <T size={13} c={muted}>
                      {`W at ${hardKinds[d.kind].hr} bpm`}
                    </T>
                  </View>
                </View>
              ))}
            </View>
            {pickedDot && (
              <Callout
                ride={pickedDot.ride}
                x={pickedDot.x}
                width={width}
                open={open}
                stats={[
                  [
                    `${pickedDot.name} at ${hardKinds[pickedDot.kind].hr}`,
                    Math.round(pickedDot.score) + ' W',
                  ],
                  ['Ridden', pickedDot.watts + ' W'],
                  ['Heart rate', pickedDot.hr + ' bpm'],
                ]}
              />
            )}
          </View>
          <Scrub
            label="Threshold and VO2 power over time"
            value={(pickedDot ? [pickedDot] : latest)
              .map(d => `${d.name} ${Math.round(d.score)} watts`)
              .join(', ')}
            onPick={pickHard}
            onStep={n => {
              const next =
                dots[pickedDot ? dots.indexOf(pickedDot) + n : dots.length - 1];
              if (next) pickDot(next);
            }}
          >
            <HardEfforts {...efforts} />
            <Svg
              width={width}
              height={hardHeight}
              style={{ position: 'absolute' }}
            >
              {pickedDot && (
                <Line
                  x1={pickedDot.x}
                  x2={pickedDot.x}
                  y2={hardHeight}
                  stroke={white}
                  strokeOpacity={0.6}
                  strokeDasharray="3 4"
                />
              )}
              {(pickedDot ? [pickedDot] : latest).map(d => (
                <Circle
                  key={d.kind}
                  cx={d.x}
                  cy={d.y}
                  r={5}
                  fill={d.color}
                  stroke={bg}
                  strokeWidth={2}
                />
              ))}
            </Svg>
            <Dates days={days} />
          </Scrub>
        </View>
      )}
      {reached.length > 0 && width > 0 && (
        <View style={{ gap: 10, marginTop: 12 }}>
          <View style={{ gap: 6 }}>
            <T b size={17}>
              Power curve
            </T>
            <View style={{ ...css.row, gap: 14 }}>
              <Key color={lime} name={'Last ' + ranges[range].name} />
              {before.some(Boolean) && <Key color="#7d8796" name="Before" />}
            </View>
            {effort && (
              <Callout
                ride={effort.ride}
                x={curveX(view.span!, width)}
                width={width}
                open={open}
                stats={[
                  [span(spans[view.span!]), effort.watts + ' W'],
                  ...(past
                    ? ([
                        ['Before', past.watts + ' W'],
                        [
                          'Change',
                          (gain > 0 ? '+' : gain ? '−' : '') +
                            Math.abs(gain) +
                            ' W',
                          gain > 0 ? green : gain ? heart : undefined,
                        ],
                      ] as [string, string, string?][])
                    : []),
                ]}
              />
            )}
          </View>
          <Scrub
            label="Best power by duration"
            value={
              effort
                ? `${span(spans[view.span!])}, ${effort.watts} watts`
                : 'Nothing picked'
            }
            onPick={pickSpan}
            onStep={n => {
              const i =
                view.span == null
                  ? 0
                  : Math.max(
                      0,
                      Math.min(
                        reached.length - 1,
                        reached.indexOf(view.span) + n,
                      ),
                    );
              pick({ span: reached[i] });
            }}
          >
            <PowerCurve
              now={now}
              before={before}
              picked={view.span}
              width={width}
            />
          </Scrub>
        </View>
      )}
      <View style={{ marginTop: 6 }}>
        <View style={{ ...css.space, marginBottom: 10 }}>
          <T b size={17}>
            Last 7 days
          </T>
          {week.length > 0 && (
            <T size={12} c={muted}>
              {week.length +
                (week.length === 1 ? ' ride · ' : ' rides · ') +
                duration(
                  Math.round(week.reduce((n, r) => n + r.seconds, 0) / 60) * 60,
                )}
            </T>
          )}
        </View>
        {week.map(r => (
          <Row key={r.id} ride={r} open={open} />
        ))}
        {!week.length && <T c={muted}>No rides</T>}
      </View>
      {!loading && missing > 0 && (
        <T size={12.5} c={muted}>
          {`${missing} ${
            missing === 1 ? 'ride' : 'rides'
          } couldn’t be loaded. Pull down to try again.`}
        </T>
      )}
    </Pressable>
  );
}
