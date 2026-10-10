// A page of "Réglages" (ui/prefs/SettingsScreen.tsx): its title and a line under it, its content at a readable width,
// and a form's save bar under the scrolling part. The frame of the member's settings forms (ServerFormScreen's
// `frame`), as AdminPage is the administration's.

import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { Body } from '../kit';
import { useGutter } from '../layout';
import { ScreenHeader } from '../nav/ScreenHeader';
import { READABLE, space } from '../theme';

/** A wide page's limit: the preview and the choices side by side, without lines too long on a large screen. */
const WIDE = 1280;

/** `wide`: the whole width (a page with a preview beside its choices), not a reading width. */
export function PrefsPage({ title, subtitle, footer, wide = false, children }: { title: string; subtitle?: string; footer?: ReactNode; wide?: boolean; children: ReactNode }) {
  const gutter = useGutter();
  const page = (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, paddingBottom: 96 }}>
      <View style={{ width: '100%', maxWidth: wide ? WIDE : READABLE, gap: space.lg }}>
        <View style={{ gap: space.md }}>
          <ScreenHeader title={title} />
          {subtitle ? <Body dim>{subtitle}</Body> : null}
        </View>
        {children}
      </View>
    </ScrollView>
  );
  return footer ? <View style={{ flex: 1 }}>{page}{footer}</View> : page;
}
