// Styled runs of text (lib/jellycrowd/markup.ts) drawn as nested <Text>: bold, italic,
// underlined, struck, and links that open in a new tab. Nothing is put in the page as HTML.

import { Text, type TextStyle } from 'react-native';
import type { Run } from '@/lib/jellycrowd/markup';
import { colors } from '../../theme';

export function RichText({ runs, style }: { runs: readonly Run[]; style?: TextStyle }) {
  return (
    <Text style={style}>
      {runs.map((r, i) => {
        const deco = [r.underline || r.href ? 'underline' : null, r.strike ? 'line-through' : null].filter(Boolean).join(' ');
        const runStyle: TextStyle = {
          fontWeight: r.bold ? '700' : undefined,
          fontStyle: r.italic ? 'italic' : undefined,
          textDecorationLine: (deco || undefined) as TextStyle['textDecorationLine'],
          color: r.href ? colors.accent : undefined,
        };
        const link = r.href ? ({ href: r.href, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' }, role: 'link' } as object) : {};
        return <Text key={i} style={runStyle} {...link}>{r.text}</Text>;
      })}
    </Text>
  );
}
