import React from 'react';
import Svg, {
  Line,
  Defs,
  LinearGradient,
  Stop,
  Path,
  Polyline,
} from 'react-native-svg';
import { blue, lime, edge } from './Palette';
import { Workout, target } from './training';

type Props = {
  w: Workout;
  f: number;
  height?: number;
  progress?: number;
  trace?: number[];
  samples?: number[][];
  accent?: string;
  mini?: boolean;
};
export default function Chart({
  w,
  f,
  height = 94,
  progress,
  trace = [],
  samples,
  accent = blue,
  mini = false,
}: Props) {
  const dur = samples?.length || w.steps.reduce((a, s) => a + s.seconds, 0);
  const max = Math.max(
    f * 1.25,
    ...w.steps.map(s => Math.max(target(s, f, 0), target(s, f, s.seconds))),
    samples?.reduce((m, s) => Math.max(m, s[1], s[4]), 0) ?? 0,
    ...trace,
  );
  const x = (s: number) => (s / dur) * 600,
    y = (v: number) => height - 1 - ((height - 5) * v) / max;
  const powers = samples?.map(s => s[1]) || trace;
  const points = (arr: number[], start = 0) => {
    const stride = Math.max(1, Math.floor(arr.length / 1200));
    return (
      arr
        .map((p, i) =>
          i % stride === 0 || i === arr.length - 1
            ? x(start + i) + ',' + y(p)
            : '',
        )
        .filter(Boolean)
        .join(' ') +
      ' ' +
      x(start + arr.length) +
      ',' +
      y(arr[arr.length - 1])
    );
  };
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
      {samples ? (
        <>
          <Polyline
            points={
              points(samples.map(s => s[4])) + ' 600,' + height + ' 0,' + height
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
      ) : (
        w.steps.map((s, i) => {
          const start = t;
          const a = x(t),
            b = x((t += s.seconds)),
            l = a + Math.min((b - a) / 10, mini ? 2 : 1.3),
            r = b - Math.min((b - a) / 10, mini ? 2 : 1.3),
            h1 = y(target(s, f, 0)),
            h2 = y(target(s, f, s.seconds));
          const active = progress != null && progress >= start && progress < t;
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
        })
      )}
      {powers.length > 1 && (
        <Polyline
          points={points(powers, Math.max(0, (progress || 0) - powers.length))}
          stroke={lime}
          strokeWidth={2.2}
          strokeLinejoin="round"
          fill="none"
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
