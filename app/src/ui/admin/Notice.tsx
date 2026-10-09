// The result of an action, at the bottom of the window: "« Dune » approuvé.", or what
// went wrong. A success fades after a few seconds; an error stays until closed or
// replaced. Read out by screen readers (status / alert).

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Platform, Text, View } from 'react-native';
import { t } from '@/i18n';
import { IconButton } from '../kit';
import { useNavFrame } from '../layout';
import { colors, font, radius, space } from '../theme';

const SUCCESS_MS = 6000;

export type NoticeTone = 'ok' | 'error';

export function useNotice(): { element: ReactElement | null; show(text: string, tone?: NoticeTone): void } {
  const [notice, setNotice] = useState<{ text: string; tone: NoticeTone; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Over the screens' part of the window: right of the sidebar, above the phone's tab bar.
  const frame = useNavFrame();

  const show = useCallback((text: string, tone: NoticeTone = 'ok') => setNotice({ text, tone, at: Date.now() }), []);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (notice?.tone === 'ok') timer.current = setTimeout(() => setNotice(null), SUCCESS_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [notice]);

  const element = notice ? (
    <View pointerEvents="box-none"
      style={{ position: Platform.OS === 'web' ? 'fixed' : 'absolute', left: frame.left, right: 0, bottom: frame.bottom + space.lg, alignItems: 'center', paddingHorizontal: space.lg, zIndex: 50 } as object}>
      <View role={notice.tone === 'error' ? 'alert' : 'status'}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: 640, backgroundColor: colors.surfaceHigh,
          borderWidth: 1, borderColor: notice.tone === 'error' ? colors.danger : colors.accent, borderRadius: radius.md,
          paddingVertical: space.sm, paddingLeft: space.lg, paddingRight: space.xs, boxShadow: '0 12px 32px rgba(0,0,0,0.5)' } as object}>
        <Text style={{ flexShrink: 1, color: notice.tone === 'error' ? colors.danger : colors.text, fontSize: font.body, lineHeight: 21 }}>{notice.text}</Text>
        <IconButton icon="close" size={32} label={t('admin.common.close')} onPress={() => setNotice(null)} />
      </View>
    </View>
  ) : null;
  return { element, show };
}
