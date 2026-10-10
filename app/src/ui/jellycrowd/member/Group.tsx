// A framed block of a settings page: its title, a hint, its fields.

import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Body, SectionTitle } from '@/ui/kit';
import { colors, radius, space } from '@/ui/theme';

export function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View role="group" aria-label={title} style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <SectionTitle>{title}</SectionTitle>
      {hint ? <Body dim>{hint}</Body> : null}
      {children}
    </View>
  );
}
