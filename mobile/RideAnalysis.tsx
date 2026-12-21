import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  white,
  raised,
  T,
} from './Edition';
import { Recording } from './calendar';
import { SlidersHorizontal } from 'lucide-react-native';
import Chart from './Chart';
import {
  Curve,
  bestCurve,
  powerCurve,
  previousRides,
  rideSignals,
  durations,
} from './analysis';

type Props = {
  ride: Recording & { samples: number[][] };
  rides: Recording[];
  fetchRide: (id: string) => Promise<{ samples: number[][] }>;
  cacheKey: string;
  np: number;
  online: boolean;
};
const violet = '#ceadff';
const time = (s: number) =>
  Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const duration = (s: number) =>
  s < 60 ? s + 's' : s % 60 ? time(s) : s / 60 + 'm';
const watts = (w: number | null) => (w == null ? '—' : w + ' W');

function useBests(
  { rides, ride, cacheKey, fetchRide, online }: Props,
  enabled: boolean,
) {
  const candidates = useMemo(() => previousRides(rides, ride), [rides, ride]);
  const [result, set] = useState<{
    curve: Curve;
    count: number;
    done: boolean;
  }>({ curve: [], count: 0, done: false });
  useEffect(() => {
    if (!enabled) return;
    set({ curve: [], count: 0, done: false });
    if (!candidates.length) return;
    let cancelled = false;
    async function load() {
      const cache = new Map<string, Curve>(
        JSON.parse((await Store.getItem(cacheKey).catch(() => null)) || '[]'),
      );
      const curves: Curve[] = [];
      let failures = 0;
      for (const r of candidates) {
        if (cancelled) return;
        let curve = cache.get(r.id);
        if (curve?.length !== durations.length) {
          if (!r.samples && (!online || failures >= 3)) continue;
          try {
            const rows = r.samples || (await fetchRide(r.id)).samples;
            if (cancelled) return;
            if (!rows?.length) continue;
            failures = 0;
            curve = powerCurve(rows);
            cache.set(r.id, curve);
          } catch {
            failures++;
            continue;
          }
        }
        curves.push(curve);
        if (curves.length % 10 === 0)
          set({ curve: bestCurve(curves), count: curves.length, done: false });
      }
      if (cancelled) return;
      set({ curve: bestCurve(curves), count: curves.length, done: true });
      await Store.setItem(
        cacheKey,
        JSON.stringify([...cache].slice(-250)),
      ).catch(() => {});
    }
    load().catch(() => {
      if (!cancelled) set({ curve: [], count: 0, done: true });
    });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, candidates, enabled, fetchRide, online]);
  return { ...result, total: candidates.length };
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
}: {
  curve: Curve;
  history: ReturnType<typeof useBests>;
  width: number;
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
  const x = (i: number) =>
    (Math.log(durations[i]) / Math.log(Math.max(2, durations[last]))) *
      (width - 10) +
    5;
  const y = (v: number) => 149 - (v / ceiling) * 144;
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
      [5, 15, 30, 60, 300, 600, 1200, 3600, 7200, 14400].includes(d) &&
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
          <Svg width={width} height={155}>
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
              y2={149}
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

export default function RideAnalysis(props: Props) {
  const { ride, np } = props;
  const { samples: rows, ftp } = ride;
  const [width, resize] = useState(0),
    [page, setPage] = useState(0),
    [load, enable] = useState(false);
  const [mode, choose] = useState('Power + HR');
  const [options, showOptions] = useState(false);
  const [index, inspect] = useState<number>();
  const scroller = useRef<ScrollView>(null);
  const signals = useMemo(() => rideSignals(rows, ftp), [rows, ftp]);
  const curve = useMemo(() => powerCurve(rows), [rows]);
  const history = useBests(props, load);
  const ratio = mode === 'W/bpm';
  const extra = ratio ? signals.efficiency : signals.intensity;
  const overlay = useMemo(
    () =>
      mode === 'Power + HR'
        ? undefined
        : {
            values: extra,
            max: extra.reduce(
              (m, v) => (Number.isFinite(v) ? Math.max(m, v * 1.1) : m),
              ratio ? 2 : 1.25,
            ),
            color: violet,
          },
    [extra, mode, ratio],
  );
  const hasHR = !!signals.meanHR;
  function go(i: number, scroll = true) {
    setPage(i);
    showOptions(false);
    if (i === 1) enable(true);
    if (scroll) scroller.current?.scrollTo({ x: i * width, animated: true });
  }
  const sample = index != null ? rows[index] : null;
  return (
    <>
      <View
        style={{ gap: 5 }}
        onLayout={e => resize(Math.floor(e.nativeEvent.layout.width))}
      >
        {width > 0 && (
          <ScrollView
            horizontal
            pagingEnabled
            directionalLockEnabled
            showsHorizontalScrollIndicator={false}
            ref={scroller}
            style={{ width }}
            key={width}
            contentOffset={{ x: page * width, y: 0 }}
            onMomentumScrollEnd={e =>
              go(e.nativeEvent.contentOffset.x > width / 2 ? 1 : 0, false)
            }
          >
            <View style={{ width, gap: 7 }}>
              <View style={{ ...css.space, minHeight: 42 }}>
                <Key color={lime} name={sample ? watts(sample[1]) : 'Power'} />
                <Key color={blue} name={sample ? watts(sample[4]) : 'Target'} />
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
                        ? Number.isFinite(extra[index])
                          ? extra[index].toFixed(2)
                          : '—'
                        : ratio
                        ? 'W/bpm'
                        : 'IF'
                    }
                  />
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Chart options"
                  accessibilityState={{ expanded: options }}
                  hitSlop={10}
                  onPress={() => showOptions(!options)}
                >
                  <SlidersHorizontal size={18} color={options ? blue : muted} />
                </Pressable>
              </View>
              {options && (
                <View style={{ ...css.row, gap: 3 }}>
                  {[
                    hasHR ? 'Power + HR' : 'Power',
                    'IF',
                    ...(hasHR ? ['W/bpm'] : []),
                  ].map((name, i) => {
                    const option = i === 0 ? 'Power + HR' : name;
                    return (
                      <Pressable
                        key={name}
                        accessibilityRole="button"
                        accessibilityState={{ selected: option === mode }}
                        onPress={() => {
                          choose(option);
                          showOptions(false);
                          inspect(undefined);
                        }}
                        style={{
                          paddingVertical: 8,
                          flex: i === 0 ? 1.4 : 1,
                          alignItems: 'center',
                          borderRadius: 10,
                          backgroundColor:
                            mode === option ? raised : 'transparent',
                        }}
                      >
                        <T b size={13} c={mode === option ? white : muted}>
                          {name}
                        </T>
                      </Pressable>
                    );
                  })}
                </View>
              )}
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
                    height={155}
                    overlay={overlay}
                    cursor={index}
                  />
                  <View style={{ ...css.space, height: 18 }}>
                    <T size={11} c={muted}>
                      0:00
                    </T>
                    <T size={11} c={index != null ? white : muted}>
                      {time(index ?? Math.floor(rows.length / 2))}
                    </T>
                    <T size={11} c={muted}>
                      {time(rows.length)}
                    </T>
                  </View>
                </View>
              </Pressable>
            </View>
            <PowerCurve width={width} curve={curve} history={history} />
          </ScrollView>
        )}
        <View style={{ ...css.row, gap: 0, justifyContent: 'center' }}>
          {['Ride profile', 'Power curve'].map((title, i) => (
            <Pressable
              key={title}
              accessibilityRole="button"
              accessibilityLabel={title}
              accessibilityState={{ selected: page === i }}
              onPress={() => go(i)}
              style={{
                height: 36,
                width: 32,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <View
                style={{
                  width: page === i ? 17 : 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: page === i ? blue : edge,
                }}
              />
            </Pressable>
          ))}
        </View>
      </View>
      {[
        ['Normalised power', Math.round(np) + ' W'],
        ['Intensity Factor', (np / ftp).toFixed(2)],
        ['Work', signals.work + ' kJ'],
        [
          'Average target',
          watts(Math.round(rows.reduce((n, r) => n + r[4], 0) / rows.length)),
        ],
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
      ].map(([name, value]) => (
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
            {value}
          </T>
        </View>
      ))}
    </>
  );
}
