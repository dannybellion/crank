import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { GestureResponderEvent, View } from 'react-native';
import { useSessionDrag } from '../useSessionDrag';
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
function Fixture() {
  drag = useSessionDrag(React.useRef(null), 'week', move);
  return <View {...drag.surfaceProps} />;
}
beforeEach(() => {
  move.mockClear();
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
afterEach(() => act(() => tree.unmount()));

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
