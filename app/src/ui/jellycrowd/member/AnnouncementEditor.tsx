// The announcement edited in its own popup (MemberBar), by an administrator: text, level and audience, as
// JellyCrowd's header editor (Web/header.js openAnnouncementEditor) - asked 09/10/2026 in place of the admin
// screen it had. The current text and level come from GET Settings/Visibility (an admin always gets them), the
// audience from GET Groups; POST Settings/Announcement replaces all three, so nothing is saved before both are
// read (a targeted announcement would turn into one for everyone). Once saved, the navigation's announcement is
// asked again (refreshVisibility) before the popup shows it.

import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { t } from '@/i18n';
import { announcementPayload, lastDayOf, normalizeLevel, ANNOUNCEMENT_LEVELS, type AnnouncementLevel } from '@/lib/jellycrowd/admin/announcement';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import type { GroupsAdminDto, VisibilitySettingDto } from '@/lib/jellycrowd/admin/types';
import { refreshVisibility } from '@/lib/jellycrowd/useAccess';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { useConfirm } from '../../admin/ConfirmDialog';
import { Checkbox, ChoiceChips, SmallButton, TextField } from '../../admin/controls';
import { colors, font, space } from '../../theme';
import { DateField } from './Pickers';

interface Loaded {
  visibility: VisibilitySettingDto;
  groups: GroupsAdminDto;
}

async function loadAnnouncement(signal: AbortSignal): Promise<Loaded> {
  const [visibility, groups] = await Promise.all([adminApi.visibility(jellyfin, signal), adminApi.groups(jellyfin, signal)]);
  return { visibility, groups };
}

const Small = ({ children, color = colors.textDim }: { children: string; color?: string }) => (
  <Text style={{ color, fontSize: font.small, lineHeight: 18 }}>{children}</Text>
);

/** The editor; `onSaved` gets the text now shown (empty: cleared). */
export function AnnouncementEditor({ onCancel, onSaved }: { onCancel(): void; onSaved(text: string): void }) {
  const load = useAsync(loadAnnouncement, []);
  if (load.data) return <Form initial={load.data} onCancel={onCancel} onSaved={onSaved} />;
  return (
    <View style={{ padding: space.md, gap: space.sm }}>
      {load.error ? (
        <>
          <Small color={colors.danger}>{adminErrorMessage(load.error)}</Small>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <SmallButton title={t('common.retry')} icon="refresh" onPress={load.reload} />
            <SmallButton title={t('admin.announcement.cancel')} onPress={onCancel} />
          </View>
        </>
      ) : <ActivityIndicator color={colors.accent} accessibilityLabel={t('common.loading')} />}
    </View>
  );
}

function Form({ initial, onCancel, onSaved }: { initial: Loaded; onCancel(): void; onSaved(text: string): void }) {
  const currentText = initial.visibility.AnnouncementText?.trim() ?? '';
  const [text, setText] = useState(initial.visibility.AnnouncementText ?? '');
  const [level, setLevel] = useState<AnnouncementLevel>(normalizeLevel(initial.visibility.AnnouncementLevel));
  const [groupIds, setGroupIds] = useState<string[]>(initial.groups.AnnouncementGroupIds ?? []);
  // Its last day (ViewLok's own, 19/10/2026).
  const [lastDay, setLastDay] = useState(lastDayOf(initial.visibility.AnnouncementEndsAt));
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const groups = initial.groups.Groups ?? [];

  const save = async (nextText: string, which: 'save' | 'clear') => {
    const body = announcementPayload(nextText, level, groupIds, which === 'clear' ? '' : lastDay);
    setBusy(which);
    setError(null);
    try {
      await adminApi.setAnnouncement(jellyfin, body);
    } catch (e) {
      setError(adminErrorMessage(e, true));
      setBusy(null);
      return;
    }
    // The navigation's announcement follows at once (no reload), as JellyCrowd's banner does.
    await refreshVisibility().catch(() => {});
    onSaved(body.Text);
  };

  const clear = async () => {
    const ok = await confirm.ask({
      title: t('admin.announcement.clearTitle'),
      message: t('admin.announcement.clearMessage'),
      confirmLabel: t('admin.announcement.clear'),
      danger: true,
    });
    if (ok) await save('', 'clear');
  };

  return (
    <View style={{ padding: space.md, gap: space.md }}>
      <TextField label={t('admin.announcement.text')} placeholder={t('admin.announcement.placeholder')} multiline value={text} onChangeText={setText}
        hint={t('admin.announcement.markdownHint')} autoFocus />
      <View style={{ gap: space.xs }}>
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.announcement.level')}</Text>
        <ChoiceChips<AnnouncementLevel> label={t('admin.announcement.level')} value={level} onChange={setLevel}
          options={ANNOUNCEMENT_LEVELS.map((l) => ({ value: l, label: t(`admin.announcement.levels.${l}`) }))} />
      </View>
      <View style={{ gap: space.xs }}>
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.announcement.until')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <DateField compact label={t('admin.announcement.until')} value={lastDay} onChange={setLastDay} min={lastDayOf(new Date(Date.now() + 1).toISOString())} />
          {lastDay ? <SmallButton title={t('admin.announcement.noEnd')} icon="close" onPress={() => setLastDay('')} /> : null}
        </View>
        <Small>{t('admin.announcement.untilHint')}</Small>
      </View>
      {groups.length > 0 && (
        <View role="group" aria-label={t('admin.announcement.audience')} style={{ gap: space.xs }}>
          <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.announcement.audience')}</Text>
          {groups.map((g) => (
            <Checkbox key={g.Id} label={g.Name || g.Id} checked={groupIds.includes(g.Id)}
              onChange={(on) => setGroupIds((ids) => (on ? [...ids, g.Id] : ids.filter((id) => id !== g.Id)))} />
          ))}
          <Small>{t('admin.announcement.audienceHint')}</Small>
        </View>
      )}
      {error ? <View role="alert"><Small color={colors.danger}>{error}</Small></View> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <SmallButton title={t('admin.announcement.clear')} kind="danger" icon="trash-outline" busy={busy === 'clear'}
          disabled={busy !== null || !currentText} onPress={() => void clear()} />
        <View style={{ flex: 1 }} />
        <SmallButton title={t('admin.announcement.cancel')} disabled={busy !== null} onPress={onCancel} />
        <SmallButton title={t('admin.announcement.save')} kind="primary" icon="checkmark" busy={busy === 'save'} disabled={busy !== null}
          onPress={() => void save(text, 'save')} />
      </View>
      {confirm.element}
    </View>
  );
}
