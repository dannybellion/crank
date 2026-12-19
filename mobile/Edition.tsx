import React from 'react';
import {
  ImageBackground,
  Pressable,
  View,
  Text,
  StyleSheet,
} from 'react-native';
import { ArrowUpRight } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { Workout, stats } from './training';
import Chart from './Chart';
export const bg = '#090b0f',
  panel = '#13161c',
  muted = '#a0a8b6',
  blue = '#83acff',
  edge = '#282c34',
  green = '#a0e5c9',
  white = '#f6f7f9',
  lime = '#e2fc63',
  primary = '#305ffe';
export const css = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  card: { padding: 18, backgroundColor: panel, borderRadius: 14, gap: 15 },
  input: {
    color: white,
    backgroundColor: bg,
    padding: 14,
    borderRadius: 9,
    fontSize: 16,
    fontFamily: 'Manrope-Medium',
  },
  line: { height: 1, backgroundColor: edge },
  grow: { flex: 1 },
  space: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
export function T({
  children,
  size = 14,
  c = white,
  b = false,
  style,
  lines,
  display = false,
  fixed = false,
}: any) {
  return (
    <Text
      numberOfLines={lines}
      adjustsFontSizeToFit={!!display}
      minimumFontScale={0.56}
      maxFontSizeMultiplier={fixed ? 1 : undefined}
      style={[
        {
          fontSize: size,
          color: c,
          fontFamily: display
            ? 'BarlowCondensed-Bold'
            : b
            ? 'Manrope-ExtraBold'
            : 'Manrope-Medium',
          includeFontPadding: false,
          letterSpacing: display
            ? -size * 0.021
            : size >= 18
            ? -size * 0.038
            : 0,
          fontVariant: ['tabular-nums'],
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export const label = (s: string, c = muted) => (
  <T size={10.5} b c={c} style={{ letterSpacing: 1.45 }}>
    {s.toUpperCase()}
  </T>
);
export const mark =
  'M44 3H20Q14 3 11 8L3 22Q-1 30 8 30H31L36 22H14L20 11H39Z M23 14H36L33 19H20Z';
export function Logo() {
  return (
    <View accessible accessibilityLabel="Crank" style={{ ...css.row, gap: 5 }}>
      <Svg width={36} height={28} viewBox="0 0 45 33">
        <Path d={mark} fill="#5481ff" />
      </Svg>
      <Text
        style={{
          fontFamily: 'BarlowCondensed-BlackItalic',
          fontSize: 29,
          color: white,
          includeFontPadding: false,
          letterSpacing: -0.7,
          paddingRight: 5,
        }}
      >
        CRANK
      </Text>
    </View>
  );
}
const themes = [
  { image: require('./art/coast.png'), color: '#87e1d4', zone: 'Endurance' },
  { image: require('./art/pass.png'), color: '#ffaf85', zone: 'Tempo' },
  { image: require('./art/peak.png'), color: '#8ab9ff', zone: 'VO₂ max' },
];
export function identity(w: Workout, f: number) {
  const intensity = Math.max(
    ...w.steps.map(s =>
      s.ramp ? Math.max(...s.ramp) : s.ftp ?? ((s.watts ?? 0) * 100) / f,
    ),
  );
  const theme = themes[intensity <= 75 ? 0 : intensity <= 100 ? 1 : 2];
  return {
    ...theme,
    zone:
      intensity === 0
        ? 'Free ride'
        : intensity < 56
        ? 'Recovery'
        : intensity <= 75
        ? 'Endurance'
        : intensity < 88
        ? 'Tempo'
        : intensity <= 94
        ? 'Sweet spot'
        : intensity <= 105
        ? 'Threshold'
        : intensity <= 120
        ? 'VO₂ max'
        : 'Anaerobic',
  };
}
export const duration = (s: number) =>
  s % 60
    ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
    : s / 60 + ' min';
export function Poster({
  w,
  f,
  on,
  large = false,
  detail = false,
}: {
  w: Workout;
  f: number;
  on?: () => void;
  large?: boolean;
  detail?: boolean;
}) {
  const m = stats(w, f),
    { image, color, zone } = identity(w, f);
  const split = w.name.split(/\s+·\s+/);
  const title = split[0];
  const extra = split.slice(1).join(' · ');
  const chip = extra || zone;
  const typeSize = large || detail ? (title.length > 10 ? 41 : 46) : 38;
  const picture = (
    <ImageBackground
      source={image}
      resizeMode="stretch"
      style={{
        minHeight: detail ? 192 : large ? 207 : 179,
        padding: 19,
        justifyContent: 'space-between',
        gap: 17,
      }}
      imageStyle={{ borderRadius: 15 }}
    >
      <View style={{ gap: 4, width: '65%' }}>
        <View style={{ ...css.row, gap: 6 }}>
          <View style={{ width: 13, height: 2, backgroundColor: color }} />
          {label(chip, color)}
        </View>
        <T
          display
          size={typeSize}
          lines={title.length < 15 ? 1 : 2}
          style={{ lineHeight: typeSize + 5 }}
        >
          {title.toUpperCase()}
        </T>
        <T size={13} c="#d6dbe4" b>
          {duration(m.seconds)} · {m.tss} TSS · {m.intensity.toFixed(2)} IF
        </T>
      </View>
      {!detail && (
        <View style={css.space}>
          <View style={{ width: '47%' }}>
            <Chart mini w={w} f={f} accent={color} height={large ? 42 : 31} />
          </View>
          <View
            style={{
              padding: 7,
              borderRadius: 40,
              backgroundColor: '#080b14aa',
              borderWidth: 1,
              borderColor: '#ffffff55',
            }}
          >
            <ArrowUpRight size={17} color={white} />
          </View>
        </View>
      )}
    </ImageBackground>
  );
  return (
    <Pressable
      accessibilityRole={on ? 'button' : undefined}
      disabled={!on}
      onPress={on}
      style={({ pressed }) => ({
        opacity: pressed ? 0.8 : 1,
        overflow: 'hidden',
        borderRadius: 15,
        backgroundColor: panel,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '#ffffff2a',
      })}
    >
      {picture}
    </Pressable>
  );
}
