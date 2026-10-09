// The frame of the settings screens: the sub-tabs (links, so each part has its address,
// like JellyCrowd's sub-tabs), and the save bar fixed at the bottom of the window, which
// also says how the last action went.

import { useEffect, useId, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { holdUpdates } from '@/lib/webUpdate';
import { useWide } from '../../layout';
import { colors, font, radius, space } from '../../theme';
import { SmallButton } from '../controls';
import { AdminPage } from '../Shell';

import { LinkTabs, type TabLink } from '../LinkTabs';

export { LinkTabs, type TabLink };

/** A section page with its sub-tabs over the content. */
export function TabbedPage({ title, subtitle, tabsLabel, tabs, current, children, footer }: {
  title: string;
  subtitle?: string;
  tabsLabel: string;
  tabs: TabLink[];
  current: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <AdminPage title={title} subtitle={subtitle} footer={footer}>
      <LinkTabs label={tabsLabel} tabs={tabs} current={current} />
      {children}
    </AdminPage>
  );
}

export interface BarMessage {
  text: string;
  tone: 'ok' | 'error' | 'warning';
}

/**
 * The save bar: how many changes wait, "Annuler les modifications", "Enregistrer"; and
 * the last result. Under the page's scrolling part (AdminPage footer), so it never hides
 * a field.
 */
export function SaveBar({ changes, invalid, busy, message, onSave, onDiscard }: {
  changes: number;
  invalid: boolean;
  busy: boolean;
  message: BarMessage | null;
  onSave(): void;
  onDiscard(): void;
}) {
  const wide = useWide();
  // Unsaved changes: the site does not update itself under them (lib/webUpdate.ts).
  const hold = useId();
  useEffect(() => {
    holdUpdates(hold, changes > 0 || busy);
    return () => holdUpdates(hold, false);
  }, [hold, changes, busy]);
  const status = message?.text ?? (invalid ? t('settings.save.invalid') : changes > 0 ? t('settings.save.changes', { count: changes }) : t('settings.save.none'));
  const tone = message?.tone ?? (invalid ? 'error' : 'ok');
  const color = tone === 'error' ? colors.danger : tone === 'warning' ? colors.gold : changes > 0 && !message ? colors.gold : colors.textDim;
  return (
    <View role="region" aria-label={t('settings.save.bar')}
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: space.sm,
        paddingVertical: space.sm, paddingHorizontal: space.lg, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Text role={tone === 'error' ? 'alert' : 'status'} style={{ flexGrow: 1, flexShrink: 1, flexBasis: wide ? 220 : 120, color, fontSize: font.small + 1, lineHeight: 20 }}>{status}</Text>
      <SmallButton title={wide ? t('settings.save.discard') : t('admin.common.cancel')} label={t('settings.save.discard')} icon="arrow-undo"
        disabled={busy || (changes === 0 && !invalid)} onPress={onDiscard} />
      <SmallButton title={t('settings.save.save')} kind="primary" icon="checkmark" busy={busy} disabled={changes === 0 || invalid} onPress={onSave} />
    </View>
  );
}

/** A framed block of settings with its heading and intro. */
export function SettingsCard({ heading, intro, label, children }: { heading?: string; intro?: string; label?: string; children: ReactNode }) {
  return (
    <View role="group" aria-label={label ?? heading}
      style={{ backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.lg, gap: space.md }}>
      {heading ? <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '700' }}>{heading}</Text> : null}
      {intro ? <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{intro}</Text> : null}
      {children}
    </View>
  );
}
