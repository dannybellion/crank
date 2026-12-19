import React, { useMemo } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Search, X, ChevronRight, ArrowLeft } from 'lucide-react-native';
import { catalog, matches, groups, Group, LibraryFilter } from './catalog';
import { Workout } from './training';
import {
  css,
  T,
  Poster,
  white,
  muted,
  panel,
  raised,
  edge,
  blue,
  green,
} from './Edition';
import { duration } from './calendar';

const profiles: Record<Group, [string, number[]]> = {
  Endurance: [green, [6, 10, 13, 13, 13, 13, 13, 13, 13, 10, 6]],
  Tempo: [blue, [6, 10, 18, 18, 18, 9, 18, 18, 18, 10, 6]],
  Threshold: ['#d3bbff', [6, 11, 23, 23, 8, 23, 23, 8, 23, 23, 6]],
  'VO₂ max': ['#ffba8b', [6, 12, 28, 8, 28, 8, 28, 8, 28, 10, 6]],
  Anaerobic: ['#ff969e', [6, 34, 7, 7, 34, 7, 7, 34, 7, 7, 6]],
};

export default function Library({
  workouts,
  ftp,
  filter,
  browse,
  open,
}: {
  workouts: Workout[];
  ftp: number;
  filter: LibraryFilter;
  browse: (next: LibraryFilter) => void;
  open: (w: Workout) => void;
}) {
  const { width } = useWindowDimensions();
  const items = useMemo(() => catalog(workouts, ftp), [workouts, ftp]);
  const { group, query } = filter;
  const results = matches(items, filter);
  const search = !!query.trim();
  const listing = group || search;
  const update = (next: string) => browse({ group, query: next });
  return (
    <>
      <View style={css.space}>
        {group ? (
          <Pressable
            style={css.row}
            accessibilityRole="button"
            accessibilityLabel="All intensities"
            onPress={() => browse({ query: '' })}
            hitSlop={8}
          >
            <ArrowLeft size={22} color={white} />
            <T size={27} b>
              {group}
            </T>
          </Pressable>
        ) : (
          <T size={29} b>
            Library
          </T>
        )}
        <T c={muted} size={13}>
          {results.length}{' '}
          {search ? (results.length === 1 ? 'match' : 'matches') : 'saved'}
        </T>
      </View>
      <View style={s.search}>
        <Search size={19} color={muted} />
        <TextInput
          style={s.field}
          accessibilityLabel="Search workouts"
          placeholder={group ? 'Search ' + group : 'Search workouts'}
          placeholderTextColor={muted}
          autoCapitalize="none"
          returnKeyType="search"
          autoCorrect={false}
          value={query}
          onChangeText={update}
        />
        {!!query && (
          <Pressable
            accessibilityLabel="Clear search"
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => update('')}
          >
            <X color={muted} size={19} />
          </Pressable>
        )}
      </View>
      {!listing ? (
        <View style={s.groups}>
          {groups.map(name => {
            const times = items
              .filter(item => item.group === name)
              .map(item => item.seconds);
            const count = times.length;
            const [color, bars] = profiles[name];
            const low = Math.min(...times),
              high = Math.max(...times);
            const span = !count
              ? ''
              : low === high
              ? duration(low)
              : low % 60 === 0 && high < 3600 && high % 60 === 0
              ? low / 60 + '–' + duration(high)
              : duration(low) + ' – ' + duration(high);
            return (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityLabel={name}
                accessibilityHint={
                  count + (count === 1 ? ' workout' : ' workouts')
                }
                accessibilityState={{ disabled: !count }}
                disabled={!count}
                style={({ pressed }) => [s.row, pressed && s.pressed]}
                onPress={() => browse({ group: name, query: '' })}
              >
                <View style={s.bars}>
                  {bars.map((height, i) => (
                    <View
                      key={i}
                      style={[
                        s.bar,
                        { height, backgroundColor: count ? color : edge },
                      ]}
                    />
                  ))}
                </View>
                <View style={s.description}>
                  <T size={19} b c={count ? white : muted}>
                    {name}
                  </T>
                  <T size={13} c={muted}>
                    {count
                      ? count +
                        (count === 1 ? ' workout' : ' workouts') +
                        '  ·  ' +
                        span
                      : 'No workouts'}
                  </T>
                </View>
                {!!count && <ChevronRight size={19} color={muted} />}
              </Pressable>
            );
          })}
        </View>
      ) : results.length ? (
        <View style={s.grid}>
          {results.map(({ w }) => (
            <View
              key={w.id}
              style={width >= 1100 ? s.third : width > 700 ? s.half : s.full}
            >
              <Poster w={w} f={ftp} on={() => open(w)} />
            </View>
          ))}
        </View>
      ) : (
        <T c={muted}>
          {search
            ? 'No workouts match your search.'
            : 'No workouts in this group.'}
        </T>
      )}
    </>
  );
}

const s = StyleSheet.create({
  search: {
    ...css.row,
    backgroundColor: panel,
    borderRadius: 12,
    borderColor: edge,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    gap: 11,
  },
  field: {
    flex: 1,
    fontFamily: 'Manrope-Medium',
    fontSize: 15,
    color: white,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 0,
  },
  groups: { gap: 10 },
  row: {
    ...css.row,
    backgroundColor: panel,
    borderRadius: 15,
    borderColor: edge,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 18,
    paddingHorizontal: 16,
    paddingVertical: 18,
    minHeight: 90,
  },
  pressed: { backgroundColor: raised },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 34 },
  bar: { width: 4, borderRadius: 1 },
  description: { flex: 1, gap: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  full: { width: '100%' },
  half: { width: '48%' },
  third: { width: '32%' },
});
