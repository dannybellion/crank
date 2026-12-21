import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { GestureResponderEvent, ScrollView, View } from 'react-native';
import { previewHeight, useSessionDrag } from '../useSessionDrag';
import { initial } from '../training';

const session = {
  id: 'scheduled',
  date: '2026-12-19',
  workout: initial.workouts[0],
};
const point = (pageY: number, pageX = 50) =>
  ({ nativeEvent: { touches: [{}], pageX, pageY } } as GestureResponderEvent);
let drag: ReturnType<typeof useSessionDrag>;
let tree: ReactTestRenderer;
const move = jest.fn(async (_id: string, _date: string) => {});
const scrollTo = jest.fn(),
  setNativeProps = jest.fn();
const list = {
  current: {
    scrollTo,
    getNativeScrollRef: () => ({ setNativeProps }),
  } as unknown as ScrollView,
};
const rendered = jest.fn();
function Fixture() {
  rendered();
  drag = useSessionDrag(list, 'week', move);
  return <View {...drag.surfaceProps} />;
}
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  act(() => {
    tree = create(<Fixture />);
  });
  Object.assign(drag.surfaceProps.ref.current!, {
    measure: (fn: Parameters<View['measure']>[0]) =>
      fn(0, 0, 300, 400, 10, 100),
  });
  drag.rows.set(session.date, { y: 0, height: 150 });
  drag.rows.set('2026-12-20', { y: 150, height: 70 });
  drag.rows.set('2026-12-21', { y: 255, height: 170 });
  act(() => {
    drag.surfaceProps.onTouchStart(point(150));
    drag.begin(session, point(150));
  });
  expect(drag.source).toBe(session);
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

it('moves one session using the day under the finger after scrolling', async () => {
  act(() => drag.surfaceProps.onTouchMove(point(260)));
  expect(drag.target).toBe('2026-12-20');
  act(() =>
    drag.scrollProps.onScroll({ nativeEvent: { contentOffset: { y: 130 } } }),
  );
  expect(drag.target).toBe('2026-12-21');
  await act(async () => drag.surfaceProps.onTouchEnd(point(260)));
  expect(move).toHaveBeenCalledTimes(1);
  expect(move).toHaveBeenCalledWith(session.id, '2026-12-21');
  expect(drag.source).toBeUndefined();
});
it.each([
  [150, 50],
  [200, 50],
  [340, 50],
  [260, 0],
  [510, 50],
])(
  'ignores a hold, original day, week header or outside drop at %i %i',
  (y, x) => {
    act(() => drag.surfaceProps.onTouchEnd(point(y, x)));
    expect(move).not.toHaveBeenCalled();
    expect(drag.source).toBeUndefined();
  },
);
it('discards a cancelled gesture', () => {
  act(() => {
    drag.surfaceProps.onTouchMove(point(260));
    drag.surfaceProps.onTouchCancel();
    drag.surfaceProps.onTouchEnd(point(260));
  });
  expect(move).not.toHaveBeenCalled();
});

it.each([254, 285, 316])(
  'places the card over the intended day when the finger is at y=%i',
  async y => {
    act(() => drag.surfaceProps.onTouchMove(point(y)));
    expect(drag.target).toBe('2026-12-20');
    const visibleCenter =
      100 + Number(JSON.stringify(drag.top)) + previewHeight / 2;
    expect(visibleCenter).toBeGreaterThanOrEqual(250);
    expect(visibleCenter).toBeLessThan(320);
    await act(async () => drag.surfaceProps.onTouchEnd(point(y)));
    expect(move).toHaveBeenCalledWith(session.id, '2026-12-20');
  },
);

it('locks scrolling on pickup and keeps moves out of the main calendar render', () => {
  expect(setNativeProps).toHaveBeenCalledWith({ scrollEnabled: false });
  const count = rendered.mock.calls.length;
  for (let y = 150; y < 450; y += 3)
    act(() => drag.surfaceProps.onTouchMove(point(y)));
  expect(rendered).toHaveBeenCalledTimes(count);
  act(() => drag.surfaceProps.onTouchCancel());
  expect(setNativeProps).toHaveBeenLastCalledWith({ scrollEnabled: true });
});
it('waits before auto-scrolling at an edge and stops immediately on cancel', () => {
  drag.scrollProps.onContentSizeChange(300, 2000);
  act(() => {
    drag.surfaceProps.onTouchMove(point(490));
    jest.advanceTimersByTime(160);
  });
  expect(scrollTo).not.toHaveBeenCalled();
  act(() => {
    jest.advanceTimersByTime(260);
  });
  expect(scrollTo).toHaveBeenCalled();
  const count = scrollTo.mock.calls.length;
  act(() => {
    drag.surfaceProps.onTouchCancel();
    jest.advanceTimersByTime(300);
  });
  expect(scrollTo).toHaveBeenCalledTimes(count);
});
