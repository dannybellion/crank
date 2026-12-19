import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  GestureResponderEvent,
  ScrollView,
  View,
} from 'react-native';
import { Session } from './training';

type Row = { y: number; height: number };
type Finger = { x: number; y: number };
type Drag = {
  session: Session;
  start: Finger;
  point: Finger;
  moved: boolean;
  target?: string;
};
type Frame = { x: number; y: number; width: number; height: number };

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
  const rows = useRef(new Map<string, Row>()).current;
  useLayoutEffect(() => {
    rows.clear();
  }, [key, rows]);
  const offset = useRef(0),
    contentHeight = useRef(0);
  const active = useRef<Drag | null>(null),
    held = useRef(false);
  const [source, setSource] = useState<Session>();
  const [target, setTarget] = useState<string>();
  const [pending, setPending] = useState<{ id: string; date: string }>();
  const [top] = useState(() => new Animated.Value(0));

  function cancel() {
    active.current = null;
    setSource(undefined);
    setTarget(undefined);
  }
  useEffect(() => {
    offset.current = 0;
    cancel();
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') cancel();
    });
    return () => sub.remove();
  }, [key]);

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
  function begin(session: Session, e: GestureResponderEvent) {
    if (
      pending ||
      active.current ||
      !frame.current.height ||
      e.nativeEvent.touches.length !== 1
    )
      return;
    const point = finger(e);
    held.current = true;
    active.current = { session, point, start: point, moved: false };
    top.setValue(Math.max(0, point.y - frame.current.y - 90));
    setSource(session);
  }
  function track(point: Finger) {
    const drag = active.current;
    if (!drag) return;
    drag.point = point;
    if (!drag.moved && Math.abs(point.y - drag.start.y) < 6) return;
    drag.moved = true;
    top.setValue(
      Math.max(
        0,
        Math.min(frame.current.height - 72, point.y - frame.current.y - 90),
      ),
    );
    const day = dropDay(rows, offset.current, frame.current, point);
    const next = day === drag.session.date ? undefined : day;
    if (next !== drag.target) {
      drag.target = next;
      setTarget(next);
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

  // Scroll even while the finger is stationary. Use the observed scroll
  // position for hit testing so a delayed native scroll can't shift a drop.
  useEffect(() => {
    if (!source) return;
    const timer = setInterval(() => {
      const drag = active.current;
      if (!drag?.moved) return;
      const { x, y, height, width } = frame.current;
      const at = drag.point.y - y;
      if (
        drag.point.x < x ||
        drag.point.x >= x + width ||
        at < 0 ||
        at >= height
      )
        return;
      const delta = at < 56 ? -7 : at > height - 56 ? 7 : 0;
      if (!delta) return;
      const next = Math.max(
        0,
        Math.min(contentHeight.current - height, offset.current + delta),
      );
      if (next !== offset.current)
        list.current?.scrollTo({ y: next, animated: false });
    }, 20);
    return () => clearInterval(timer);
  }, [source, list]);

  return {
    rows,
    source,
    target,
    top,
    held,
    pending,
    begin,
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
      scrollEnabled: !source,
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
