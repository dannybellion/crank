import React from 'react';
import Svg, {
  Polygon,
  Line,
  Polyline,
  Defs,
  LinearGradient,
  Stop,
} from 'react-native-svg';
import { Workout, target } from './training';
export default function Chart({
  w,
  f,
  height = 94,
  progress,
  trace = [],
  samples,
}: {
  w: Workout;
  f: number;
  height?: number;
  progress?: number;
  trace?: number[];
  samples?: number[][];
}) {
  const dur = samples?.length || w.steps.reduce((a, s) => a + s.seconds, 0);
  const max = Math.max(
    f * 1.25,
    ...w.steps.map(s => Math.max(target(s, f, 0), target(s, f, s.seconds))),
    ...(samples ? [samples.reduce((m, s) => Math.max(m, s[1], s[4]), 0)] : []),
  );
  const x = (s: number) => (s / dur) * 600,
    y = (p: number) => 100 - (96 * p) / max;
  let t = 0;
  const powers = samples?.map(s => s[1]) || trace;
  function points(arr: number[], start = 0) {
    const stride = Math.max(1, Math.floor(arr.length / 1000));
    return arr
      .map((p, i) => (i % stride === 0 ? x(start + i) + ',' + y(p) : ''))
      .filter(Boolean)
      .join(' ');
  }
  return (
    <Svg
      height={height}
      width="100%"
      viewBox="0 0 600 100"
      preserveAspectRatio="none"
    >
      <Defs>
        <LinearGradient id="b" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#559eff" />
          <Stop offset="1" stopColor="#2056e8" />
        </LinearGradient>
      </Defs>
      {[25, 50, 75, 99].map(h => (
        <Line key={h} x1={0} x2={600} y1={h} y2={h} stroke="#282e39" />
      ))}
      {samples ? (
        <Polyline
          points={points(samples.map(s => s[4]))}
          stroke="#5295ff"
          strokeWidth={3}
          fill="none"
        />
      ) : (
        w.steps.map((s, i) => {
          const l = x(t),
            r = x((t += s.seconds));
          return (
            <Polygon
              key={i}
              points={[
                l,
                100,
                l,
                y(target(s, f, 0)),
                r,
                y(target(s, f, s.seconds)),
                r,
                100,
              ].join(' ')}
              fill={s.free ? '#293449' : 'url(#b)'}
              opacity={(progress ?? 0) >= t ? 0.45 : 1}
              stroke="#141720"
              strokeWidth={0.6}
            />
          );
        })
      )}
      {powers.length > 1 && (
        <Polyline
          points={points(powers, Math.max(0, (progress || 0) - powers.length))}
          stroke="#ffdc72"
          strokeWidth={2}
          fill="none"
        />
      )}
      {progress != null && (
        <Line
          x1={x(progress)}
          x2={x(progress)}
          y1={0}
          y2={100}
          stroke="white"
          strokeWidth={2}
        />
      )}
    </Svg>
  );
}
