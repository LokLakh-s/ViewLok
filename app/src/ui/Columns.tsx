// Items side by side as the room allows (asked 02/10/2026): as many columns as hold `min` each (lib/columns.ts),
// each the same width; one column on a phone or until the width is known. The container keeps its role and name
// (a list), each item its own (a list item) inside a box of the column's width.

import { Children, isValidElement, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { columnCount, columnWidth } from '@/lib/columns';

export function Columns({ min, max = 6, gap, rowGap = gap, role, label, style, children }: {
  /** The narrowest a column may be, in the page's units. */
  min: number;
  max?: number;
  /** Between columns; `rowGap`, between rows (the same by default). */
  gap: number;
  rowGap?: number;
  role?: 'list';
  label?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const count = columnCount(width, min, gap, max);
  const each = count > 1 ? columnWidth(width, count, gap) : null;
  return (
    <View role={role} aria-label={label} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: gap, rowGap }, style]}>
      {Children.toArray(children).map((child, i) => (
        <View key={isValidElement(child) && child.key !== null ? child.key : i} style={{ width: each ?? '100%' }}>{child}</View>
      ))}
    </View>
  );
}
