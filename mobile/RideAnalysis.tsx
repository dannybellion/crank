import React, { useState, useEffect, useMemo } from 'react';
import { Pressable, View, ScrollView, StyleSheet } from 'react-native';
import Store from '@react-native-async-storage/async-storage';
import Svg, { Path, Line, Circle } from 'react-native-svg';
import {
  css,
  blue,
  heart,
  lime,
  muted,
  edge,
  violet,
  white,
  T,
} from './Edition';
import { clock, Recording } from './calendar';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import Chart from './Chart';
import Pager from './Pager';
import Sheet, { peek } from './Sheet';
import {
  Curve,
  bestCurve,
  decoupling,
  rideEfficiency,
  powerCurve,
  previousRides,
  rideSignals,
  durations,
} from './analysis';

type Props = {
  header?: React.ReactNode;
  ride: Recording & { samples: number[][] };
  rides: Recording[];
  fetchRide: (id: string) => Promise<{ samples: number[][] }>;
  cacheKey: string;
  np: number;
  online: boolean;
};
const duration = (s: number) =>
  s < 60 ? s + 's' : s % 60 ? clock(s) : s / 60 + 'm';
const watts = (w: number | null) => (w == null ? '—' : w + ' W');

type Past = { curve: Curve; efficiency: number | null };
type PastRide = Past & { ride: Recording };

function useHistory(
  { rides, ride, cacheKey, fetchRide, online }: Props,
  enabled: boolean,
) {
  const candidates = useMemo(() => previousRides(rides, ride), [rides, ride]);
  const [result, set] = useState<{ past: PastRide[]; done: boolean }>({
    past: [],
    done: false,
  });
  useEffect(() => {
    if (!enabled) return;
    set({ past: [], done: !candidates.length });
    if (!candidates.length) return;
    let cancelled = false;
    async function load() {
      const cache = new Map<string, Past>(
        JSON.parse((await Store.getItem(cacheKey).catch(() => null)) || '[]'),
      );
      const past: PastRide[] = [];
      let failures = 0;
      for (const r of candidates) {
        if (cancelled) return;
        let known = cache.get(r.id);
        // Versions before 1.10 cached the curve alone, or a plain ratio as `ef`.
        if (
          known?.curve?.length !== durations.length ||
          known.efficiency === undefined
        ) {
          if (!r.samples && (!online || failures >= 3)) continue;
          try {
            const rows = r.samples || (await fetchRide(r.id)).samples;
            if (cancelled) return;
            if (!rows?.length) continue;
            failures = 0;
            known = {
              curve: powerCurve(rows),
              efficiency: rideEfficiency(rows),
            };
            cache.set(r.id, known);
          } catch {
            failures++;
            continue;
          }
        }
        past.push({ ...known, ride: r });
        if (past.length % 10 === 0) set({ past: [...past], done: false });
      }
      if (cancelled) return;
      set({ past, done: true });
      await Store.setItem(
        cacheKey,
        JSON.stringify([...cache].slice(-250)),
      ).catch(() => {});
    }
    load().catch(() => {
      if (!cancelled) set({ past: [], done: true });
    });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, candidates, enabled, fetchRide, online]);
  const curve = useMemo(
    () => bestCurve(result.past.map(p => p.curve)),
    [result.past],
  );
  return {
    ...result,
    curve,
    count: result.past.length,
    total: candidates.length,
  };
}

const day = (started: number) =>
  new Date(started).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });

function EfficiencyTrend({
  ride,
  ef,
  history,
  width,
}: {
  ride: Recording;
  ef: number;
  history: ReturnType<typeof useHistory>;
  width: number;
}) {
  const [picked, pick] = useState<string>();
  const points = [
    ...history.past.flatMap(p =>
      p.efficiency == null ? [] : [{ ride: p.ride, ef: p.efficiency }],
    ),
    { ride, ef },
  ].sort((a, b) => a.ride.started - b.ride.started);
  const selected = Math.max(
    0,
    points.findIndex(p => p.ride.id === (picked ?? ride.id)),
  );
  const shown = points[selected];
  const values = points.map(p => p.ef);
  // Rides usually differ by a few hundredths, so zoom in on the range ridden.
  const low = Math.floor(Math.min(...values) * 10 - 0.5) / 10,
    high = Math.ceil(Math.max(...values) * 10 + 0.5) / 10;
  const first = points[0].ride.started,
    span = ride.started - first;
  const x = (started: number) =>
    span ? 34 + ((started - first) / span) * (width - 41) : width - 7;
  const y = (v: number) => 119 - ((v - low) / (high - low)) * 112;
  const missing = history.total - history.count;
  return (
    <View style={{ width, gap: 7 }}>
      <View style={css.space}>
        <T size={13} c={muted} lines={1} style={{ flexShrink: 1 }}>
          {day(shown.ride.started)} · {shown.ride.name}
        </T>
        <T b c={shown.ride.id === ride.id ? lime : blue}>
          {shown.ef.toFixed(2)}
        </T>
      </View>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel="Efficiency by ride"
        accessibilityValue={{
          text: day(shown.ride.started) + ' ' + shown.ef.toFixed(2),
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => {
          const step = e.nativeEvent.actionName === 'increment' ? 1 : -1;
          pick(points[selected + step]?.ride.id ?? shown.ride.id);
        }}
        onPress={e => {
          const pos = e.nativeEvent.locationX;
          const gap = (p: typeof shown) => Math.abs(x(p.ride.started) - pos);
          pick(points.reduce((n, p) => (gap(p) < gap(n) ? p : n)).ride.id);
        }}
      >
        <View pointerEvents="none">
          <Svg width={width} height={125}>
            {[low, high].map(v => (
              <Line
                key={v}
                x1={34}
                x2={width}
                y1={y(v)}
                y2={y(v)}
                stroke={edge}
              />
            ))}
            <Path
              d={points
                .map(
                  (p, i) => (i ? 'L' : 'M') + x(p.ride.started) + ' ' + y(p.ef),
                )
                .join(' ')}
              stroke={blue}
              strokeWidth={1.5}
              strokeOpacity={0.5}
              fill="none"
            />
            {points.map((p, i) => (
              <Circle
                key={p.ride.id}
                cx={x(p.ride.started)}
                cy={y(p.ef)}
                r={i === selected ? 5 : 3.2}
                fill={p.ride.id === ride.id ? lime : blue}
              />
            ))}
          </Svg>
          {[low, high].map(v => (
            <T
              key={v}
              size={11}
              c={muted}
              style={{ position: 'absolute', left: 0, top: y(v) - 8 }}
            >
              {v.toFixed(1)}
            </T>
          ))}
          <View style={{ ...css.space, paddingLeft: 34 }}>
            <T size={11} c={muted}>
              {span ? day(first) : ''}
            </T>
            <T size={11} c={muted}>
              {day(ride.started)}
            </T>
          </View>
        </View>
      </Pressable>
      <T size={12} c={muted}>
        {!history.done
          ? 'Loading earlier rides…'
          : missing
          ? missing + ' earlier rides couldn’t be loaded.'
          : points.length === 1
          ? 'No other rides with heart rate in the 90 days before this one.'
          : 'Normalised power ÷ heart rate over 90 days, adjusted so easy and hard rides compare. Higher means more power for each heartbeat.'}
      </T>
    </View>
  );
}

function Key({ color, name }: { color: string; name: string }) {
  return (
    <View style={{ ...css.row, gap: 5 }}>
      <View
        style={{
          width: 12,
          height: 3,
          backgroundColor: color,
          borderRadius: 2,
        }}
      />
      <T c={muted} size={12}>
        {name}
      </T>
    </View>
  );
}

function PowerCurve({
  curve,
  history,
  width,
  height,
}: {
  curve: Curve;
  history: ReturnType<typeof useHistory>;
  width: number;
  height: number;
}) {
  const [picked, pick] = useState<number>();
  const last = curve.reduce<number>((n, w, i) => (w == null ? n : i), 0);
  const selected = Math.min(last, picked ?? durations.indexOf(300));
  const ceiling = Math.max(
    50,
    ...[...curve, ...history.curve.slice(0, last + 1)].map(
      v => Math.ceil((v || 0) / 50) * 50,
    ),
  );
  const shortest = durations[0];
  const x = (i: number) =>
    (Math.log(durations[i] / shortest) /
      Math.log(Math.max(2, durations[last] / shortest))) *
      (width - 10) +
    5;
  const y = (v: number) => height - 6 - (v / ceiling) * (height - 11);
  const line = (values: Curve, color: string) => {
    const d = values
      .slice(0, last + 1)
      .map((v, i) => (v == null ? '' : (i ? 'L' : 'M') + x(i) + ' ' + y(v)))
      .join(' ');
    return d.trim() ? (
      <Path
        d={d + 'h0.1'}
        stroke={color}
        fill="none"
        strokeWidth={2.3}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    ) : null;
  };
  const marks = (values: Curve, color: string) => {
    const value = values[selected];
    return value == null ? null : (
      <Circle
        cx={x(selected)}
        cy={y(value)}
        r={3.6}
        fill={color}
        stroke="#15181d"
        strokeWidth={1.2}
      />
    );
  };
  const ticks = [0];
  for (const [i, d] of durations.entries())
    if (
      i < last &&
      [30, 60, 300, 600, 1200, 3600, 7200, 14400].includes(d) &&
      x(i) - x(ticks[ticks.length - 1]) > 42 &&
      x(last) - x(i) > 46
    )
      ticks.push(i);
  if (last) ticks.push(last);
  const previous = history.curve[selected];
  const note = !history.total
    ? 'No earlier rides'
    : !history.done
    ? 'Loading…'
    : !history.count
    ? 'Unavailable'
    : previous == null
    ? 'No matching effort'
    : null;
  const partial =
    history.done && history.count > 0 && history.count < history.total;
  return (
    <View style={{ width, gap: 7 }}>
      <View style={{ ...css.space, minHeight: 42 }}>
        <View style={{ gap: 3 }}>
          <Key color={lime} name="This ride" />
          <T b c={lime} size={17}>
            {watts(curve[selected])}
          </T>
        </View>
        <T b>{duration(durations[selected])} best</T>
        <View style={{ gap: 3, alignItems: 'flex-end' }}>
          <Key
            color={blue}
            name={partial ? '90-day best · partial' : '90-day best'}
          />
          <T
            b
            c={note ? muted : blue}
            size={note ? 12 : 17}
            style={{ lineHeight: 22 }}
          >
            {note ?? watts(previous)}
          </T>
        </View>
      </View>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel="Best average power by duration"
        accessibilityValue={{
          text: duration(durations[selected]) + ' ' + watts(curve[selected]),
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e =>
          pick(
            Math.max(
              0,
              Math.min(
                last,
                selected + (e.nativeEvent.actionName === 'increment' ? 1 : -1),
              ),
            ),
          )
        }
        onPress={e => {
          const pos = e.nativeEvent.locationX;
          pick(
            durations
              .slice(0, last + 1)
              .reduce(
                (n, _, i) =>
                  Math.abs(x(i) - pos) < Math.abs(x(n) - pos) ? i : n,
                0,
              ),
          );
        }}
      >
        <View pointerEvents="none">
          <Svg width={width} height={height}>
            {[0, 0.5, 1].map(k => (
              <Line
                key={k}
                x2={width}
                y1={y(k * ceiling)}
                y2={y(k * ceiling)}
                stroke={edge}
              />
            ))}
            <Line
              x1={x(selected)}
              x2={x(selected)}
              y1={3}
              y2={height - 6}
              stroke={muted}
              strokeDasharray="3 4"
            />
            {line(history.curve, blue)}
            {line(curve, lime)}
            {marks(history.curve, blue)}
            {marks(curve, lime)}
          </Svg>
          <View style={{ height: 18 }}>
            {ticks.map(i => (
              <T
                key={i}
                size={11}
                c={muted}
                style={{
                  position: 'absolute',
                  left: i === 0 ? 0 : i === last ? undefined : x(i) - 20,
                  right: i === last && i !== 0 ? 0 : undefined,
                  width: 40,
                  textAlign: i === 0 ? 'left' : i === last ? 'right' : 'center',
                }}
              >
                {duration(durations[i])}
              </T>
            ))}
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const divider = {
  borderTopWidth: StyleSheet.hairlineWidth,
  borderColor: edge,
  paddingTop: 12,
};

export default function RideAnalysis(props: Props) {
  const { ride, np, header } = props;
  const { samples: rows, ftp } = ride;
  const [{ width, height }, resize] = useState({ width: 0, height: 0 });
  const [load, enable] = useState(false);
  const [index, inspect] = useState<number>();
  const signals = useMemo(() => rideSignals(rows), [rows]);
  const curve = useMemo(() => powerCurve(rows), [rows]);
  const history = useHistory(props, load);
  const ef = useMemo(() => rideEfficiency(rows) || null, [rows]);
  const [trend, showTrend] = useState(false);
  const drift = useMemo(() => decoupling(rows), [rows]);
  const hasHR = !!signals.meanHR;
  // Rides from outside have no targets, and power only with a meter.
  const targeted = useMemo(() => rows.some(r => r[4]), [rows]);
  const powered = np > 0;
  const { efficiency } = signals;
  const overlay = useMemo(
    () =>
      hasHR && powered
        ? {
            values: efficiency,
            max: efficiency.reduce(
              (m, v) => (Number.isFinite(v) ? Math.max(m, v * 1.1) : m),
              2,
            ),
            color: violet,
          }
        : undefined,
    [efficiency, hasHR, powered],
  );
  const sample = index != null ? rows[index] : null;
  // The chart takes the space left by its readings, time axis and page dots.
  const chartHeight = Math.max(120, height - 42 - 7 - 18 - 36);
  const stats: string[][] = [
    ...(powered
      ? [
          ['Normalised power', Math.round(np) + ' W'],
          ['Intensity Factor', (np / ftp).toFixed(2)],
          ['Work', signals.work + ' kJ'],
        ]
      : []),
    ...(targeted
      ? [
          [
            'Average target',
            watts(Math.round(rows.reduce((n, r) => n + r[4], 0) / rows.length)),
          ],
        ]
      : []),
    [
      'Average cadence',
      Math.round(rows.reduce((n, r) => n + r[2], 0) / rows.length) + ' rpm',
    ],
    ...(hasHR
      ? [
          ['Average heart rate', signals.meanHR + ' bpm'],
          ['Peak heart rate', signals.peak + ' bpm'],
        ]
      : []),
  ];
  const lost =
    drift == null ? '' : (Math.round(drift * 10) / 10 || 0).toFixed(1) + '%';
  const glance = [
    ...(ef == null ? [] : [['Efficiency', ef.toFixed(2)]]),
    ...(lost ? [['Decoupling', lost]] : []),
    ...(powered
      ? [
          ['Norm. power', stats[0][1]],
          ['Intensity', stats[1][1]],
          ['Work', stats[2][1]],
        ]
      : stats.map(([name, value]) => [name.replace('Average', 'Avg'), value])),
  ].slice(0, 3);
  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        {header}
        <View
          style={styles.chart}
          onLayout={e =>
            resize({
              width: Math.floor(e.nativeEvent.layout.width),
              height: Math.floor(e.nativeEvent.layout.height),
            })
          }
        >
          {width > 0 && (
            <View style={StyleSheet.absoluteFill}>
              <Pager
                width={width}
                titles={['Ride profile', 'Power curve']}
                onPage={i => i === 1 && enable(true)}
              >
                {[
                  <View key="profile" style={{ gap: 7 }}>
                    <View style={{ ...css.space, minHeight: 42 }}>
                      {powered && (
                        <Key
                          color={lime}
                          name={sample ? watts(sample[1]) : 'Power'}
                        />
                      )}
                      {targeted && (
                        <Key
                          color={blue}
                          name={sample ? watts(sample[4]) : 'Target'}
                        />
                      )}
                      {hasHR && (
                        <Key
                          color={heart}
                          name={
                            sample
                              ? sample[3]
                                ? sample[3] + ' bpm'
                                : '—'
                              : 'Heart rate'
                          }
                        />
                      )}
                      {overlay && (
                        <Key
                          color={violet}
                          name={
                            index != null
                              ? Number.isFinite(efficiency[index])
                                ? efficiency[index].toFixed(2)
                                : '—'
                              : 'Efficiency'
                          }
                        />
                      )}
                    </View>
                    <Pressable
                      accessibilityHint="Tap the chart for readings at a point in the ride."
                      accessibilityLabel="Inspect ride profile"
                      onPress={e =>
                        inspect(
                          Math.max(
                            0,
                            Math.min(
                              rows.length - 1,
                              Math.floor(
                                (e.nativeEvent.locationX / width) * rows.length,
                              ),
                            ),
                          ),
                        )
                      }
                    >
                      <View pointerEvents="none">
                        <Chart
                          w={{ id: '', name: '', steps: [] }}
                          samples={rows}
                          f={ftp}
                          height={chartHeight}
                          overlay={overlay}
                          cursor={index}
                        />
                        <View style={{ ...css.space, height: 18 }}>
                          <T size={11} c={muted}>
                            0:00
                          </T>
                          <T size={11} c={index != null ? white : muted}>
                            {clock(index ?? Math.floor(rows.length / 2))}
                          </T>
                          <T size={11} c={muted}>
                            {clock(rows.length)}
                          </T>
                        </View>
                      </View>
                    </Pressable>
                  </View>,
                  <PowerCurve
                    key="curve"
                    width={width}
                    height={chartHeight}
                    curve={curve}
                    history={history}
                  />,
                ]}
              </Pager>
            </View>
          )}
        </View>
      </ScrollView>
      <Sheet title="Ride stats" glance={glance}>
        {ef != null && (
          <View style={[divider, { gap: 12 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'Efficiency ' + ef.toFixed(2)}
              accessibilityHint="Shows how it compares with earlier rides."
              accessibilityState={{ expanded: trend }}
              hitSlop={8}
              onPress={() => {
                enable(true);
                showTrend(!trend);
              }}
              style={css.space}
            >
              <T c={muted}>Efficiency</T>
              <View style={{ ...css.row, gap: 6 }}>
                <T b size={16} c={blue}>
                  {ef.toFixed(2)}
                </T>
                {trend ? (
                  <ChevronUp size={18} color={blue} />
                ) : (
                  <ChevronDown size={18} color={blue} />
                )}
              </View>
            </Pressable>
            {trend && width > 0 && (
              <EfficiencyTrend
                ride={ride}
                ef={ef}
                history={history}
                width={width}
              />
            )}
          </View>
        )}
        {drift != null && (
          <View style={[css.space, divider]}>
            <View style={{ gap: 2 }}>
              <T c={muted}>Aerobic decoupling</T>
              <T size={12} c={muted}>
                Power per heartbeat lost from first to second half
              </T>
            </View>
            <T b size={16}>
              {lost}
            </T>
          </View>
        )}
        {stats.map(([name, value]) => (
          <View key={name} style={[css.space, divider]}>
            <T c={muted}>{name}</T>
            <T b size={16}>
              {value}
            </T>
          </View>
        ))}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, overflow: 'hidden' },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: peek + 4,
    gap: 16,
  },
  chart: { flex: 1, minHeight: 260 },
});
