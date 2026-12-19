import React from 'react';
import { Image, Pressable, View, Text, StyleSheet } from 'react-native';
import { ArrowUpRight } from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Workout, stats } from './training';
import Chart from './Chart';
import { bg, panel, white, text, edge, muted, blue } from './Palette';
export * from './Palette';
export const css = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  card: {
    padding: 18,
    backgroundColor: panel,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: edge,
    gap: 16,
  },
  input: {
    color: white,
    backgroundColor: bg,
    padding: 14,
    borderRadius: 9,
    fontSize: 16,
    fontFamily: 'Manrope-Medium',
  },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: edge },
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
  c,
  b = false,
  style,
  lines,
  display = false,
  fixed = false,
  strong = false,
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
          color: c ?? (b || display ? white : text),
          fontFamily: display
            ? strong
              ? 'BarlowCondensed-Bold'
              : 'BarlowCondensed-SemiBold'
            : b
            ? size >= 18
              ? 'Manrope-Bold'
              : 'Manrope-SemiBold'
            : 'Manrope-Medium',
          includeFontPadding: false,
          letterSpacing: display
            ? -size * 0.017
            : size >= 18
            ? -size * 0.034
            : size > 12
            ? -0.16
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
  <T size={11} b c={c} style={{ letterSpacing: 1.05 }}>
    {s.toUpperCase()}
  </T>
);
export const mark =
  'M44 3H20Q14 3 11 8L3 22Q-1 30 8 30H31L36 22H14L20 11H39Z M23 14H36L33 19H20Z';
export function Logo() {
  return (
    <View accessible accessibilityLabel="Crank" style={{ ...css.row, gap: 4 }}>
      <Svg width={30} height={24} viewBox="0 0 45 33">
        <Path d={mark} fill={blue} />
      </Svg>
      <Text
        style={{
          fontFamily: 'BarlowCondensed-BlackItalic',
          fontSize: 25,
          color: white,
          includeFontPadding: false,
          letterSpacing: -0.38,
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
  // Measure the poster itself: a tablet sidebar can be narrower than a phone.
  const [cardWidth, setCardWidth] = React.useState(360);
  const compact = cardWidth < 326;
  const artWidth = Math.min(320, Math.round(cardWidth * 0.72));
  const typeSize = Math.min(
    large || detail ? (title.length > 10 ? 41 : 46) : 38,
    Math.round(cardWidth * 0.109),
  );

  const picture = (
    <View
      onLayout={({ nativeEvent }) =>
        setCardWidth(Math.floor(nativeEvent.layout.width))
      }
      style={{
        minHeight: detail ? 148 : large ? 207 : 179,
        padding: compact ? 16 : 20,
        justifyContent: 'space-between',
        gap: 17,
      }}
    >
      <View
        style={{
          position: 'absolute',
          pointerEvents: 'none',
          right: 0,
          top: 0,
          width: artWidth,
          height: artWidth / 2,
        }}
      >
        <Image
          source={image}
          style={{
            // Inset the faded edges to avoid a one-pixel seam at fractional scales.
            right: 0,
            top: 0,
            width: '99%',
            height: '99%',
            position: 'absolute',
            opacity: 0.5,
          }}
        />
        <Svg key={artWidth} width={artWidth} height={artWidth / 2}>
          <Defs>
            <LinearGradient id="left" x1="0" x2="0.65" y1="0" y2="0">
              <Stop offset="0" stopColor={panel} />
              <Stop offset="0.3" stopColor={panel} />
              <Stop offset="1" stopColor={panel} stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id="bottom" x1="0" x2="0" y1="0.55" y2="1">
              <Stop offset="0" stopColor={panel} stopOpacity={0} />
              <Stop offset="1" stopColor={panel} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#left)" />
          <Rect width="100%" height="100%" fill="url(#bottom)" />
        </Svg>
      </View>
      <View style={{ gap: 6 }}>
        <View style={{ ...css.row, gap: 6 }}>
          <View style={{ width: 14, height: 1.5, backgroundColor: color }} />
          {label(chip, color)}
        </View>
        <T
          display
          size={typeSize}
          lines={2}
          style={{
            maxWidth: '68%',
            lineHeight: typeSize + 3,
            letterSpacing: -0.45,
          }}
        >
          {title.toUpperCase()}
        </T>
        <View style={{ ...css.row, gap: compact ? 6 : 9 }}>
          {[
            duration(m.seconds),
            m.tss + ' TSS',
            m.intensity.toFixed(2) + ' IF',
          ].map((metric, i) => (
            <React.Fragment key={i}>
              {i > 0 && (
                <View
                  style={{ width: 1, height: 10, backgroundColor: '#ffffff40' }}
                />
              )}
              <T
                size={compact ? 12 : 12.5}
                c="#e0e4eb"
                b
                lines={1}
                style={{ letterSpacing: 0.08, flexShrink: 1 }}
              >
                {metric}
              </T>
            </React.Fragment>
          ))}
        </View>
      </View>
      {!detail && (
        <View style={css.space}>
          <View style={{ width: '46%' }}>
            <Chart mini w={w} f={f} accent={color} height={large ? 38 : 30} />
          </View>
          <View
            style={{
              padding: 7,
              borderRadius: 40,
              backgroundColor: '#0d141c90',
              borderWidth: 1,
              borderColor: '#ffffff45',
            }}
          >
            <ArrowUpRight size={16} strokeWidth={1.7} color={white} />
          </View>
        </View>
      )}
    </View>
  );
  return (
    <Pressable
      accessibilityRole={on ? 'button' : undefined}
      disabled={!on}
      onPress={on}
      style={({ pressed }) => ({
        opacity: pressed ? 0.87 : 1,
        transform: [{ scale: pressed ? 0.989 : 1 }],
        overflow: 'hidden',
        borderRadius: 16,
        backgroundColor: panel,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: '#ffffff2a',
      })}
    >
      {picture}
    </Pressable>
  );
}
