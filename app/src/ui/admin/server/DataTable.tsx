// A table as jellyfin-web's dashboard lists them (devices, API keys, activity, logs): its columns, a sort by a
// column's heading, and the rows a page at a time. Wider than the room, it scrolls sideways, as the members' table.

import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, Text, View, type ViewStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { colors, font, radius, space } from '../../theme';
import { SmallButton } from '../controls';
import { Empty } from '../Shell';

export interface Column<T> {
  id: string;
  header: string;
  width: number;
  /** Takes what is left of the room. */
  grow?: boolean;
  center?: boolean;
  /** The heading is said, not shown (the actions' column). */
  headerHidden?: boolean;
  render(row: T): ReactNode;
  /** What the column sorts on; without it, the heading does not sort. */
  sort?(row: T): string | number;
}

type Sort = { id: string; desc: boolean };

export function DataTable<T>({ label, columns, rows, rowKey, rowLabel, initialSort, empty, pageSize = 50 }: {
  label: string;
  columns: Column<T>[];
  rows: readonly T[];
  rowKey(row: T): string;
  rowLabel?(row: T): string;
  initialSort?: Sort;
  empty: string;
  pageSize?: number;
}) {
  const [sort, setSort] = useState<Sort | null>(initialSort ?? null);
  const [limit, setLimit] = useState(pageSize);
  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.id === sort.id);
    if (!sort || !col?.sort) return rows;
    const by = col.sort;
    const desc = sort.desc;
    return [...rows].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true });
      return desc ? -d : d;
    });
  }, [rows, columns, sort]);
  if (!rows.length) return <Empty>{empty}</Empty>;
  const total = columns.reduce((a, c) => a + c.width, 0);
  const cell = (c: Column<T>): ViewStyle => ({
    width: c.grow ? undefined : c.width, minWidth: c.width, flexGrow: c.grow ? 1 : 0, flexShrink: 0, flexBasis: c.grow ? c.width : undefined,
    paddingHorizontal: space.sm, justifyContent: 'center', alignItems: c.center ? 'center' : 'flex-start',
  });
  const rest = sorted.length - limit;
  return (
    <View style={{ gap: space.md }}>
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: '100%' }}>
        <View role="table" aria-label={label} style={{ minWidth: total, flexGrow: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' }}>
          <View role="row" style={{ flexDirection: 'row', paddingVertical: space.sm, backgroundColor: colors.surfaceHigh }}>
            {columns.map((c) => {
              const on = sort?.id === c.id;
              const heading = c.headerHidden ? null : (
                <Text numberOfLines={2} style={{ color: on ? colors.text : colors.textDim, fontSize: font.small - 1, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3 }}>
                  {c.header}
                </Text>
              );
              return (
                <View key={c.id} role="columnheader" aria-label={c.headerHidden ? c.header : undefined}
                  aria-sort={on ? (sort!.desc ? 'descending' : 'ascending') : c.sort ? 'none' : undefined} style={cell(c)}>
                  {c.sort ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('server.table.sortBy', { column: c.header })}
                      onPress={() => setSort(on ? { id: c.id, desc: !sort!.desc } : { id: c.id, desc: false })}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {heading}
                      <Ionicons name={on ? (sort!.desc ? 'arrow-down' : 'arrow-up') : 'swap-vertical'} size={12} color={on ? colors.accent : colors.textDim} />
                    </Pressable>
                  ) : heading}
                </View>
              );
            })}
          </View>
          {sorted.slice(0, limit).map((row, i) => (
            <View key={rowKey(row)} role="row" aria-label={rowLabel?.(row)}
              style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.border,
                backgroundColor: i % 2 ? colors.surface : 'transparent' }}>
              {columns.map((c) => <View key={c.id} role="cell" style={cell(c)}>{c.render(row)}</View>)}
            </View>
          ))}
        </View>
      </ScrollView>
      {rest > 0 && (
        <View style={{ alignItems: 'flex-start' }}>
          <SmallButton icon="chevron-down" title={t('admin.common.showMore', { count: rest })} onPress={() => setLimit((l) => l + pageSize)} />
        </View>
      )}
    </View>
  );
}

/** A cell's text: dim, small, on as many lines as it needs. */
export function CellText({ children, dim = false, mono = false, lines }: { children: ReactNode; dim?: boolean; mono?: boolean; lines?: number }) {
  return (
    <Text numberOfLines={lines} selectable={mono}
      style={{ color: dim ? colors.textDim : colors.text, fontSize: font.small + 1, lineHeight: 19, fontFamily: mono ? 'monospace' : undefined }}>
      {children}
    </Text>
  );
}
