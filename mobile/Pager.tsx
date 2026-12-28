import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { blue, css, edge } from './Edition';

// Charts side by side. Swipe, or tap a dot.
export default function Pager({
  width,
  titles,
  children,
  dotHeight = 36,
  onPage,
}: {
  width: number;
  titles: string[];
  children: React.ReactNode[];
  dotHeight?: number;
  onPage?: (page: number) => void;
}) {
  const scroller = useRef<ScrollView>(null);
  const [page, setPage] = useState(0);
  function show(i: number) {
    setPage(i);
    onPage?.(i);
  }
  return (
    <View>
      <ScrollView
        horizontal
        pagingEnabled
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        ref={scroller}
        style={{ width }}
        key={width}
        contentOffset={{ x: page * width, y: 0 }}
        onMomentumScrollEnd={e =>
          show(Math.round(e.nativeEvent.contentOffset.x / width))
        }
      >
        {children.map((child, i) => (
          <View key={titles[i]} style={{ width }}>
            {child}
          </View>
        ))}
      </ScrollView>
      <View style={{ ...css.row, gap: 0, justifyContent: 'center' }}>
        {titles.map((title, i) => (
          <Pressable
            key={title}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityState={{ selected: page === i }}
            hitSlop={{ top: 6, bottom: 10 }}
            onPress={() => {
              show(i);
              scroller.current?.scrollTo({ x: i * width, animated: true });
            }}
            style={{
              height: dotHeight,
              width: 32,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: page === i ? 17 : 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: page === i ? blue : edge,
              }}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}
