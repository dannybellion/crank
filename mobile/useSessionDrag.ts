import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  GestureResponderEvent,
  NativeModules,
  ScrollView,
  View,
} from 'react-native';
import { Session } from './training';

type Row = { y: number; height: number };
type Finger = { x: number; y: number };
type Frame = { x: number; y: number; width: number; height: number };
type Drag = {
  session: Session;
  start: Finger;
  point: Finger;
  moved: boolean;
  target?: string;
};
type Preview = { source: Session; target?: string };
export const previewHeight = 64;

function dropDay(
  rows: Map<string, Row>,
  offset: number,
  view: Frame,
  point: Finger,
) {
  const y = point.y - view.y;
  if (
    point.x < view.x ||
    point.x >= view.x + view.width ||
    y < 0 ||
    y >= view.height
  )
    return;
  for (const [day, row] of rows) {
    if (y + offset >= row.y && y + offset < row.y + row.height) return day;
  }
}

// Only the floating card, its source and the two affected rows subscribe.
// Finger movement updates the transform without rendering the agenda.
function previewStore() {
  let snapshot: Preview | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (next?: Preview) => {
      snapshot = next;
      listeners.forEach(fn => fn());
    },
  };
}

const finger = (e: GestureResponderEvent) => ({
  x: e.nativeEvent.pageX,
  y: e.nativeEvent.pageY,
});
export function useSessionDrag(
  list: React.RefObject<ScrollView | null>,
  key: string,
  move: (id: string, day: string) => Promise<void>,
) {
  const surface = useRef<View>(null);
  const frame = useRef<Frame>({ x: 0, y: 0, width: 0, height: 0 });
  const [rows] = useState(() => new Map<string, Row>());
  const offset = useRef(0),
    contentHeight = useRef(0);
  const active = useRef<Drag | null>(null),
    held = useRef(false);
  const [pending, setPending] = useState<{ id: string; date: string }>();
  const [top] = useState(() => new Animated.Value(0));
  const [preview] = useState(previewStore);
  const animation = useRef<number | null>(null);

  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    list.current?.getNativeScrollRef()?.setNativeProps({ scrollEnabled: true });
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    animation.current = null;
    preview.set();
  }, [list, preview]);

  useLayoutEffect(() => {
    rows.clear();
    offset.current = 0;
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') cancel();
    });
    return () => {
      sub.remove();
      cancel();
    };
  }, [key, cancel, rows]);

  function start(e: GestureResponderEvent) {
    if (e.nativeEvent.touches.length !== 1) {
      cancel();
      return;
    }
    held.current = false;
    surface.current?.measure((_x, _y, width, height, x, y) => {
      frame.current = { x, y, width, height };
    });
  }

  function position(point: Finger) {
    top.setValue(
      Math.max(
        0,
        Math.min(
          frame.current.height - previewHeight,
          point.y - frame.current.y - previewHeight / 2,
        ),
      ),
    );
  }
  function begin(session: Session, e: GestureResponderEvent) {
    if (
      pending ||
      active.current ||
      !frame.current.height ||
      e.nativeEvent.touches.length !== 1
    )
      return;
    const point = finger(e);
    list.current
      ?.getNativeScrollRef()
      ?.setNativeProps({ scrollEnabled: false });
    held.current = true;
    active.current = { session, point, start: point, moved: false };
    position(point);
    preview.set({ source: session });
    NativeModules.Ride?.dragHaptic?.();
    autoScroll();
  }
  function track(point: Finger) {
    const drag = active.current;
    if (!drag) return;
    drag.point = point;
    if (!drag.moved && Math.abs(point.y - drag.start.y) < 5) return;
    drag.moved = true;
    position(point);
    const day = dropDay(rows, offset.current, frame.current, point);
    const next = day === drag.session.date ? undefined : day;
    if (next !== drag.target) {
      drag.target = next;
      preview.set({ source: drag.session, target: next });
    }
  }
  function end(e: GestureResponderEvent) {
    const drag = active.current;
    if (!drag) return;
    track(finger(e));
    cancel();
    if (!drag.target) return;
    const id = drag.session.id,
      date = drag.target;
    setPending({ id, date });
    move(id, date).finally(() => setPending(undefined));
  }

  // A brief dwell allows a quick drop on a partially visible day. Ramp
  // speed with distance into the edge and integrate per display frame.
  function autoScroll() {
    let entered = 0,
      previous = 0,
      direction = 0,
      desired = offset.current;
    function tick(now: number) {
      const drag = active.current;
      if (!drag) return;
      animation.current = requestAnimationFrame(tick);
      const { x, y, width, height } = frame.current;
      const at = drag.point.y - y;
      const outside =
        drag.point.x < x || drag.point.x >= x + width || at < 0 || at >= height;
      const edge = Math.min(52, height / 5);
      const dir =
        !drag.moved || outside
          ? 0
          : at < edge
          ? -1
          : at > height - edge
          ? 1
          : 0;
      if (dir !== direction) {
        entered = now;
        desired = offset.current;
        direction = dir;
      }
      const dt = Math.min(32, now - previous);
      previous = now;
      if (!dir || now - entered < 180) return;
      const depth = 1 - Math.min(at, height - at) / edge;
      const speed =
        (60 + 440 * depth * depth) * Math.min(1, (now - entered - 180) / 180);
      const next = Math.max(
        0,
        Math.min(
          contentHeight.current - height,
          desired + (dir * speed * dt) / 1000,
        ),
      );
      if (next !== desired)
        list.current?.scrollTo({ y: next, animated: false });
      desired = next;
    }
    animation.current = requestAnimationFrame(tick);
  }

  return {
    rows,
    preview,
    top,
    held,
    pending,
    begin,
    get source() {
      return preview.get()?.source;
    },
    get target() {
      return preview.get()?.target;
    },
    surfaceProps: {
      ref: surface,
      collapsable: false,
      onTouchStart: start,
      onTouchMove: (e: GestureResponderEvent) => {
        if (active.current) track(finger(e));
      },
      onTouchEnd: end,
      onTouchCancel: cancel,
    },
    scrollProps: {
      scrollEventThrottle: 16,
      removeClippedSubviews: false,
      onContentSizeChange: (_: number, h: number) => {
        contentHeight.current = h;
      },
      onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => {
        offset.current = e.nativeEvent.contentOffset.y;
        if (active.current) track(active.current.point);
      },
    },
  };
}
