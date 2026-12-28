import React from 'react';
import Svg, {
  Line,
  Defs,
  LinearGradient,
  Stop,
  Path,
  Polyline,
} from 'react-native-svg';
import { blue, lime, edge, heart } from './Palette';
import { Workout, Step, target } from './training';

type IntervalEdit = { index: number; seconds: number; restart: boolean };

// Keep the time already ridden when the rider changes the workout timeline.
// Only the chart uses these partial intervals. The trainer follows the original steps.
function playedSteps(steps: Step[], edits: IntervalEdit[]) {
  if (!edits.length) return steps;
  const played: Step[] = [];
  let next = 0;
  for (const { index, seconds, restart } of edits) {
    while (next < index) played.push(steps[next++]);
    const step = steps[index];
    if (seconds > 0) {
      const part = { ...step, seconds };
      if (step.ramp) {
        const [a, b] = step.ramp;
        part.ramp = [
          a,
          a + ((b - a) * (seconds - 1)) / Math.max(1, step.seconds - 1),
        ];
      }
      played.push(part);
    }
    next = restart ? index : index + 1;
  }
  return played.concat(steps.slice(next));
}

type Props = {
  w: Workout;
  f: number;
  height?: number;
  progress?: number;
  trace?: number[];
  heartTrace?: number[];
  overlay?: { values: number[]; max: number; color: string };
  cursor?: number;
  edits?: IntervalEdit[];
  samples?: number[][];
  accent?: string;
  mini?: boolean;
  // Show only this many seconds either side of the current position.
  around?: number;
};
function Chart({
  w,
  f,
  height = 94,
  progress,
  trace = [],
  heartTrace,
  overlay,
  cursor,
  edits = [],
  samples,
  accent = blue,
  mini = false,
  around,
}: Props) {
  const steps = playedSteps(w.steps, edits);
  const dur = samples?.length || steps.reduce((a, s) => a + s.seconds, 0);
  const max = Math.max(
    f * 1.25,
    ...steps.map(s => Math.max(target(s, f, 0), target(s, f, s.seconds))),
    samples?.reduce((m, s) => Math.max(m, s[1], s[4]), 0) ?? 0,
    trace.reduce((peak, power) => Math.max(peak, power), 0),
  );
  const from = around ? (progress ?? 0) - around : 0,
    span = around ? around * 2 : dur;
  const x = (s: number) => ((s - from) / span) * 600,
    y = (v: number) => height - 1 - ((height - 5) * v) / max;
  const powers = samples?.map(s => s[1]) || trace;
  const points = (arr: number[]) => {
    // Keep both extremes in each chart column, in the order they happened.
    // A fixed stride can miss a one-second power drop entirely.
    const begin = Math.max(0, Math.floor(from));
    if (arr.length <= begin) return '';
    const stride = Math.max(1, Math.ceil(span / 600));
    const vertices: string[] = [];
    let previous = -1;
    function add(i: number) {
      if (i === previous) return;
      vertices.push(x(i) + ',' + y(arr[i]));
      previous = i;
    }
    add(begin);
    for (let i = begin; i < arr.length; i += stride) {
      let low = i,
        high = i;
      const until = Math.min(arr.length, i + stride);
      for (let j = i + 1; j < until; j++) {
        if (arr[j] < arr[low]) low = j;
        if (arr[j] > arr[high]) high = j;
      }
      add(Math.min(low, high));
      add(Math.max(low, high));
    }
    add(arr.length - 1);
    vertices.push(x(arr.length) + ',' + y(arr[arr.length - 1]));
    return vertices.join(' ');
  };
  const beats = heartTrace || samples?.map(s => s[3]);
  // Draw each stretch of valid readings separately. A missing strap sample
  // should leave a gap, not a sudden plunge to zero.
  function series(
    values: number[],
    limit: number,
    color: string,
    ignoreZero = false,
  ) {
    const step = Math.max(1, Math.ceil(span / 600));
    let path = '',
      last = -1;
    const add = (i: number) => {
      if (i === last) return;
      path +=
        (last < 0 ? 'M' : 'L') +
        x(i).toFixed(2) +
        ' ' +
        y((values[i] * max) / limit).toFixed(2);
      last = i;
    };
    for (let i = Math.max(0, Math.floor(from)); i < values.length; i++) {
      if (!Number.isFinite(values[i]) || (ignoreZero && !values[i])) {
        if (last >= 0) add(i - 1);
        last = -1;
      } else if (last < 0 || i % step === 0 || i === values.length - 1) add(i);
    }
    return path ? (
      <Path d={path} stroke={color} strokeWidth={1.8} fill="none" />
    ) : null;
  }
  let t = 0;
  return (
    <Svg
      width="100%"
      height={height}
      viewBox={'0 0 600 ' + height}
      preserveAspectRatio="none"
    >
      <Defs>
        <LinearGradient id="bars" x1="0" y1="0" x2="0" y2="1">
          <Stop
            offset="0"
            stopColor={mini ? accent : '#77a6f5'}
            stopOpacity={mini ? 0.83 : 0.72}
          />
          <Stop
            offset="1"
            stopColor={mini ? accent : '#5388ef'}
            stopOpacity={mini ? 0.34 : 0.16}
          />
        </LinearGradient>
      </Defs>
      {!mini &&
        [0, 0.5, 1].map(v => (
          <Line
            key={v}
            x2={600}
            y1={y(v * f)}
            y2={y(v * f)}
            stroke={v === 1 ? '#505762' : edge}
            strokeDasharray={v === 1 ? '4 6' : undefined}
          />
        ))}
      {samples
        ? samples.some(s => s[4]) && (
            <>
              <Polyline
                points={
                  points(samples.map(s => s[4])) +
                  ' 600,' +
                  height +
                  ' 0,' +
                  height
                }
                fill="url(#bars)"
              />
              <Polyline
                points={points(samples.map(s => s[4]))}
                stroke={accent}
                strokeWidth={2}
                fill="none"
              />
            </>
          )
        : steps.map((s, i) => {
            const start = t;
            const a = x(t),
              b = x((t += s.seconds)),
              l = a + Math.min((b - a) / 10, mini ? 2 : 1.3),
              r = b - Math.min((b - a) / 10, mini ? 2 : 1.3),
              h1 = y(target(s, f, 0)),
              h2 = y(target(s, f, s.seconds));
            const active =
              progress != null && progress >= start && progress < t;
            const top = 'M' + l + ' ' + h1 + 'L' + r + ' ' + h2;
            return (
              <React.Fragment key={i}>
                <Path
                  d={top + 'V' + height + 'H' + l + 'Z'}
                  fill="url(#bars)"
                  opacity={
                    progress == null || active ? 1 : progress >= t ? 0.38 : 0.73
                  }
                />
                <Path
                  d={top}
                  stroke={accent}
                  strokeWidth={mini ? 1 : active ? 2 : 1.45}
                />
              </React.Fragment>
            );
          })}
      {powers.length > 1 && (!samples || powers.some(Boolean)) && (
        <Polyline
          points={points(powers)}
          stroke={lime}
          strokeWidth={2.2}
          strokeLinejoin="round"
          fill="none"
        />
      )}
      {beats &&
        series(
          beats,
          beats.reduce((m, v) => Math.max(m, v), 200),
          heart,
          true,
        )}
      {overlay && series(overlay.values, overlay.max, overlay.color)}
      {cursor != null && (
        <Line
          x1={x(cursor)}
          x2={x(cursor)}
          y1={0}
          y2={height}
          stroke="#f1f3f6"
          strokeWidth={1.3}
        />
      )}
      {progress != null && (
        <Line
          x1={x(progress)}
          x2={x(progress)}
          y1={0}
          y2={height}
          stroke="#ecf3ff"
          strokeWidth={1.5}
        />
      )}
    </Svg>
  );
}

export default React.memo(Chart);
