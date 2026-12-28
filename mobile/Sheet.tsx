import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { T, css, edge, muted, panel } from './Edition';

export const peek = 98;

// A card resting at the bottom of the screen. Tap or drag its top to open it.
export default function Sheet({
  title,
  glance,
  children,
}: {
  title: string;
  glance: string[][];
  children: React.ReactNode;
}) {
  const { height } = useWindowDimensions();
  const full = Math.max(peek + 60, Math.min(560, height - 230));
  const travel = full - peek;
  const [open, setOpen] = useState(false);
  const dragged = useRef(false);
  const y = useRef(new Animated.Value(travel)).current;
  useEffect(() => {
    Animated.spring(y, {
      toValue: open ? 0 : travel,
      bounciness: 0,
      useNativeDriver: true,
    }).start();
  }, [open, travel, y]);
  const pan = useMemo(() => {
    const start = open ? 0 : travel;
    const settle = (toOpen: boolean) => {
      if (toOpen !== open) setOpen(toOpen);
      else
        Animated.spring(y, {
          toValue: start,
          bounciness: 0,
          useNativeDriver: true,
        }).start();
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        dragged.current = true;
      },
      onPanResponderMove: (_, g) =>
        y.setValue(Math.max(0, Math.min(travel, start + g.dy))),
      onPanResponderRelease: (_, g) =>
        settle(start + g.dy + g.vy * 150 < travel / 2),
      onPanResponderTerminate: () => settle(open),
    });
  }, [open, travel, y]);
  return (
    <Animated.View
      style={[styles.card, { height: full, transform: [{ translateY: y }] }]}
    >
      <View {...pan.panHandlers}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityValue={{ text: glance.map(g => g.join(' ')).join(', ') }}
          accessibilityState={{ expanded: open }}
          onPressIn={() => {
            dragged.current = false;
          }}
          // Letting go after a drag must not count as a tap as well.
          onPress={() => dragged.current || setOpen(!open)}
          style={styles.top}
        >
          <View style={styles.handle} />
          {open ? (
            <View style={[css.space, styles.line]}>
              <T b size={17}>
                {title}
              </T>
              <ChevronDown size={20} color={muted} />
            </View>
          ) : (
            <View style={[css.row, styles.line]}>
              {glance.map(([name, value]) => (
                <View key={name} style={css.grow}>
                  <T size={12} c={muted} lines={1}>
                    {name}
                  </T>
                  <T b size={19} lines={1}>
                    {value}
                  </T>
                </View>
              ))}
            </View>
          )}
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      >
        {children}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    bottom: 0,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 680,
    backgroundColor: panel,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    borderColor: edge,
  },
  top: { height: peek, paddingHorizontal: 20, paddingTop: 9 },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: muted,
    opacity: 0.6,
  },
  line: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 24, gap: 14 },
});
