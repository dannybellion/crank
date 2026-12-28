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
  blue,
  css,
  danger,
  edge,
  fitness as fitnessBlue,
  green,
  heart,
  lime,
  muted,
  panel,
  violet,
  white,
} from './Edition';
import { add, date, duration, parse, Recording } from './calendar';
import {
  bestEfforts,
  Best,
  daysUntil,
  efficiencyTrend,
  fitnessByDay,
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
// No day follows today.
export type HistoryView = { range: Range; day: string | null };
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
        r => !r.sim && r.status !== 'Simulation' && !saved.has(r.id),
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

// Tap or drag sideways to pick a point. Dragging up or down still scrolls.
function Scrub({
  label,
  value,
  onPick,
  onStep,
  children,
}: {
  label: string;
  value: string;
  onPick: (x: number) => void;
  onStep: (n: number) => void;
  children: React.ReactNode;
}) {
  const pick = useRef(onPick);
  pick.current = onPick;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: e => pick.current(e.nativeEvent.locationX),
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
        onPress={e => onPick(e.nativeEvent.locationX)}
      >
        <View pointerEvents="none">{children}</View>
      </Pressable>
    </View>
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

type Trend = ReturnType<typeof efficiencyTrend>;
const chartHeight = 280;
type TimelineProps = {
  days: string[];
  fitness: number[];
  trend: Trend;
  width: number;
};
// Efficiency has its own band above fitness, on the same dates.
function scales({ days, fitness, trend, width }: TimelineProps) {
  const top = trend.length ? 114 : 14;
  const high = Math.max(...fitness, 1),
    low = Math.min(...fitness);
  const floor = Math.max(0, low - (high - low) * 0.9 - 3);
  const efs = trend.map(p => p.ef);
  const least = Math.min(...efs),
    range = Math.max(...efs) - least;
  const position = new Map(days.map((d, i) => [d, i]));
  const x = (i: number) => 6 + (i / (days.length - 1)) * (width - 12);
  return {
    x,
    at: (day: string) => x(position.get(day)!),
    fit: (v: number) =>
      chartHeight -
      4 -
      ((v - floor) / (high - floor)) * (chartHeight - 4 - top),
    ef: (v: number) => (range ? 88 - ((v - least) / range) * 74 : 50),
  };
}
const Timeline = React.memo(function Timeline(props: TimelineProps) {
  const { days, fitness, trend, width } = props;
  const { x, at, fit, ef } = scales(props);
  const line = path(fitness.map((v, i) => [x(i), fit(v)]));
  return (
    <Svg width={width} height={chartHeight}>
      <Defs>
        <LinearGradient id="fitness" x1="0" x2="0" y1="0" y2="1">
          <Stop offset="0" stopColor={fitnessBlue} stopOpacity={0.42} />
          <Stop offset="1" stopColor={fitnessBlue} stopOpacity={0.03} />
        </LinearGradient>
      </Defs>
      <Path
        d={`${line}L${x(days.length - 1)} ${chartHeight}L${x(
          0,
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
      {trend.map((p, i) => (
        <Circle
          key={i}
          cx={at(p.day)}
          cy={ef(p.ef)}
          r={days.length > 200 ? 2 : 3}
          fill={violet}
          opacity={0.45}
        />
      ))}
      <Path
        d={path(trend.map(p => [at(p.day), ef(p.trend)]))}
        fill="none"
        stroke={violet}
        strokeWidth={2.4}
        strokeLinejoin="round"
      />
      <Line x2={width} y1={chartHeight} y2={chartHeight} stroke={edge} />
    </Svg>
  );
});

const curveHeight = 200;
const gutter = 44;
function PowerCurve({
  now,
  before,
  picked,
  width,
}: {
  now: Best[];
  before: Best[];
  picked: number;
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
  const mark = now[picked];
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
        <Line
          x1={x(picked)}
          x2={x(picked)}
          y1={4}
          y2={curveHeight}
          stroke={white}
          strokeOpacity={0.6}
          strokeDasharray="3 4"
        />
        {mark && (
          <Circle
            cx={x(picked)}
            cy={y(mark.watts)}
            r={5.5}
            fill={lime}
            stroke={bg}
            strokeWidth={2}
          />
        )}
      </Svg>
      {grid.map(w => (
        <T
          key={w}
          size={11}
          c={muted}
          fixed
          style={{ position: 'absolute', right: 0, top: y(w) - 8 }}
        >
          {w} W
        </T>
      ))}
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
const nearest = (x: number, width: number) =>
  spans.reduce(
    (n, _, i) =>
      Math.abs(curveX(i, width) - x) < Math.abs(curveX(n, width) - x) ? i : n,
    0,
  );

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

const change = (n: number, digits = 0) =>
  +Math.abs(n).toFixed(digits) === 0
    ? 'level'
    : (n > 0 ? 'up ' : 'down ') + Math.abs(n).toFixed(digits);

export default function History(props: Props) {
  const { rides: recordings, open, view, setView } = props;
  const { measured, loading } = useMeasured(props);
  const { range, day: chosen } = view;
  const choose = (d: string | null) => setView({ range, day: d });
  const [picked, pick] = useState(spans.indexOf(300));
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
      trend: efficiencyTrend(rides),
    };
  }, [today, first, rides]);
  const count = ranges[range].days;
  const timeline = useMemo(() => {
    const days = all.days.slice(-count);
    return {
      days,
      fitness: all.fitness.slice(-count),
      trend: all.trend.filter(p => p.day >= days[0] && p.day <= today),
      width,
    };
  }, [all, count, today, width]);
  const { days, fitness, trend } = timeline;
  const end = days.length - 1;
  const day = chosen ?? today;
  const index = days.indexOf(day);
  const { now, before } = useMemo(
    () => ({
      now: bestEfforts(rides, add(day, 1 - count), day),
      before: bestEfforts(rides, add(day, 1 - 2 * count), add(day, -count)),
    }),
    [rides, day, count],
  );
  const week = rides
    .filter(r => r.day > add(day, -7) && r.day <= day)
    .reverse();
  // The latest endurance ride up to the chosen day.
  const latest = trend.reduce<Trend[number] | undefined>(
    (n, p) => (p.day <= day ? p : n),
    undefined,
  );
  const scrub = (i: number) => {
    const n = Math.max(0, Math.min(end, i));
    choose(n === end ? null : days[n]);
  };
  const effort = now[picked],
    past = before[picked];
  const gain = effort && past ? effort.watts - past.watts : null;
  const compared = before.some(Boolean);
  const { x, at, fit, ef } = scales(timeline);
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
            onPress={() => setView({ range: r, day: null })}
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
  const note = loading
    ? null
    : missing
    ? `${missing} ${
        missing === 1 ? 'ride' : 'rides'
      } couldn’t be loaded. Pull down to try again.`
    : first > add(today, -42)
    ? 'Fitness starts from zero and takes about six weeks of riding to settle.'
    : null;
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
    <>
      {title}
      <View onLayout={e => setWidth(Math.floor(e.nativeEvent.layout.width))}>
        <View style={{ flexDirection: 'row', gap: 36 }}>
          <View>
            <Key color={fitnessBlue} name="Fitness" />
            <T display strong size={54}>
              {Math.round(fitness[index])}
            </T>
          </View>
          {trend.length > 0 && (
            <View>
              <Key color={violet} name="Endurance efficiency" />
              <T display strong size={54}>
                {latest ? latest.trend.toFixed(2) : '—'}
              </T>
            </View>
          )}
        </View>
        <View style={{ ...css.space, minHeight: 24, marginBottom: 6 }}>
          <T size={12.5} b={!!chosen}>
            {chosen
              ? short(chosen)
              : `Fitness ${change(
                  Math.round(fitness[end]) - Math.round(fitness[0]),
                )}` +
                (trend.length > 1
                  ? ` and efficiency ${change(
                      trend[trend.length - 1].trend - trend[0].trend,
                      2,
                    )}`
                  : '') +
                ` since ${short(days[0])}`}
          </T>
          {chosen && (
            <Pressable
              accessibilityRole="button"
              hitSlop={12}
              onPress={() => choose(null)}
            >
              <T b size={12.5} c={blue}>
                Back to today
              </T>
            </Pressable>
          )}
        </View>
        {width > 0 && (
          <Scrub
            label="Fitness and endurance efficiency over time"
            value={`${short(day)}, fitness ${Math.round(fitness[index])}`}
            onPick={px => scrub(Math.round(((px - 6) / (width - 12)) * end))}
            onStep={n => scrub(index + n * 7)}
          >
            <Timeline {...timeline} />
            <Svg
              width={width}
              height={chartHeight}
              style={{ position: 'absolute' }}
            >
              {chosen && (
                <Line
                  x1={x(index)}
                  x2={x(index)}
                  y1={4}
                  y2={chartHeight}
                  stroke={white}
                  strokeOpacity={0.7}
                  strokeDasharray="3 4"
                />
              )}
              <Circle
                cx={x(index)}
                cy={fit(fitness[index])}
                r={5.5}
                fill={fitnessBlue}
                stroke={bg}
                strokeWidth={2}
              />
              {latest && (
                <Circle
                  cx={at(latest.day)}
                  cy={ef(latest.trend)}
                  r={5}
                  fill={violet}
                  stroke={bg}
                  strokeWidth={2}
                />
              )}
            </Svg>
            <View style={{ ...css.space, marginTop: 5 }}>
              {[short(days[0]), short(days[Math.floor(end / 2)]), 'Today'].map(
                (name, i) => (
                  <T key={i} size={11} c={muted}>
                    {name}
                  </T>
                ),
              )}
            </View>
          </Scrub>
        )}
      </View>
      {now.some(Boolean) && width > 0 && (
        <View style={{ gap: 6, marginTop: 8 }}>
          <View style={css.space}>
            <T b size={17}>
              Power curve
            </T>
            <View style={{ ...css.row, gap: 10 }}>
              <Key
                color={lime}
                name={
                  chosen
                    ? `${ranges[range].name} to ${short(chosen)}`
                    : 'Last ' + ranges[range].name
                }
              />
              {compared && <Key color="#7d8796" name="Before" />}
            </View>
          </View>
          <View style={{ ...css.space, gap: 12 }}>
            <View style={{ ...css.row, gap: 7 }}>
              <T b size={17}>
                {span(spans[picked]) +
                  ' · ' +
                  (effort ? effort.watts + ' W' : '—')}
              </T>
              {gain != null && (
                <T b size={13} c={gain > 0 ? green : gain ? danger : muted}>
                  {gain ? (gain > 0 ? '▲ ' : '▼ ') + Math.abs(gain) : 'Same'}
                </T>
              )}
            </View>
            {effort && (
              <T size={12} c={muted} lines={1} style={{ flexShrink: 1 }}>
                {effort.ride.name + ', ' + short(effort.ride.day)}
              </T>
            )}
          </View>
          <Scrub
            label="Best power by duration"
            value={
              span(spans[picked]) +
              (effort ? ', ' + effort.watts + ' watts' : '')
            }
            onPick={px => pick(nearest(px, width))}
            onStep={n =>
              pick(Math.max(0, Math.min(spans.length - 1, picked + n)))
            }
          >
            <PowerCurve
              now={now}
              before={before}
              picked={picked}
              width={width}
            />
          </Scrub>
        </View>
      )}
      <View style={{ marginTop: 6 }}>
        <View style={{ ...css.space, marginBottom: 10 }}>
          <T b size={17}>
            {chosen
              ? short(add(chosen, -6)) + ' – ' + short(chosen)
              : 'Last 7 days'}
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
      {note && (
        <T size={12.5} c={muted}>
          {note}
        </T>
      )}
    </>
  );
}
