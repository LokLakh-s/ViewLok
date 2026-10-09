// "Médias sans propriétaire" (ViewLok's server only, decided 02/10/2026): the libraries where a title nobody owns is
// deleted everywhere (UnownedCleanupLibraryIds: Films, Séries and Enfants at the changeover), and what the deletion
// task would delete now (GET Maintenance/Unowned, from the saved setting): to look at before switching it on.

import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { episodeCode } from '@/lib/jellycrowd/admin/removal';
import { formatBytes } from '@/lib/jellycrowd/admin/quotas';
import { virtualFolders } from '@/lib/jellycrowd/admin/settings/api';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import type { UnownedPlanDto } from '@/lib/jellycrowd/admin/types';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Loading } from '../../kit';
import { colors, font, space } from '../../theme';
import { Actions, Checkbox, Meta, SmallButton } from '../controls';
import { SettingsCard } from './Frame';
import type { TabContext } from './SettingsScreens';

type Candidate = UnownedPlanDto['Candidates'][number];

/** "Severance - saison 2", "Severance - S02E01", or the name. */
export function candidateLabel(c: Candidate): string {
  const series = c.SeriesName ?? c.Name;
  if (c.Kind === 'season' && c.Season != null) return `${series} - ${t('media.delete.seasonN', { n: c.Season })}`;
  if (c.Kind === 'episode' && c.Season != null && c.Episode != null) return `${series} - ${episodeCode(c.Season, c.Episode)}`;
  return c.Name;
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

function Preview({ onClose }: { onClose(): void }) {
  const plan = useAsync((signal) => adminApi.unownedPlan(jellyfin, signal), []);
  const p = plan.data;
  return (
    <View role="region" aria-label={t('settings.unowned.previewTitle')} style={{ gap: space.sm }}>
      {!p && !plan.error ? <Loading /> : null}
      {plan.error ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small + 1 }}>{t('settings.unowned.loadFailed')}</Text> : null}
      {p ? (
        <>
          <Meta>{t('settings.unowned.summary', { considered: p.Considered, titles: p.Titles, unexplained: p.Unexplained ?? p.Titles, limit: p.Limit })}</Meta>
          {(p.Unexplained ?? p.Titles) > p.Limit ? <Text role="alert" style={{ color: colors.gold, fontSize: font.small + 1, lineHeight: 20 }}>{t('settings.unowned.tooMany')}</Text> : null}
          {p.Candidates.length === 0 ? <Text style={{ color: colors.text, fontSize: font.body }}>{t('settings.unowned.nothing')}</Text> : null}
          <View role="list" style={{ gap: 2 }}>
            {p.Candidates.map((c) => (
              <Text role="listitem" key={c.ItemId} style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>
                {t('settings.unowned.candidate', { library: c.Library, label: candidateLabel(c), size: formatBytes(c.SizeBytes) })}
              </Text>
            ))}
          </View>
          {p.Skipped.length ? (
            <View role="list" aria-label={t('settings.unowned.skippedTitle')} style={{ gap: 2 }}>
              {p.Skipped.map((x) => (
                <Text role="listitem" key={x.ItemId} style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>
                  {t(x.Reason === 'recent' ? 'settings.unowned.skippedRecent' : 'settings.unowned.skippedNoTmdb', { library: x.Library, name: x.Name })}
                </Text>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      <Actions>
        <SmallButton title={t('settings.unowned.closePreview')} onPress={onClose} />
        <SmallButton title={t('settings.unowned.refresh')} icon="refresh" onPress={plan.reload} />
      </Actions>
    </View>
  );
}

export function UnownedCard({ ctx }: { ctx: TabContext }) {
  const libraries = useAsync((signal) => virtualFolders(settingsTransport, signal), []);
  const saved = Array.isArray(ctx.snapshot.UnownedCleanupLibraryIds) ? (ctx.snapshot.UnownedCleanupLibraryIds as string[]) : [];
  const [chosen, setChosen] = useState<string[]>(saved);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const savedKey = saved.join(',');
  useEffect(() => { setChosen(saved); }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const norm = (id: string) => id.replace(/-/g, '').toLowerCase();
  const has = (id: string) => chosen.some((c) => norm(c) === norm(id));
  const toggle = (id: string, on: boolean) => setChosen((list) => (on ? [...list, norm(id)] : list.filter((c) => norm(c) !== norm(id))));
  const save = async () => {
    setBusy(true);
    await ctx.saveOthers([{ kind: 'set', key: 'UnownedCleanupLibraryIds', from: saved, to: chosen }], t('settings.unowned.saved'));
    setBusy(false);
  };
  return (
    <SettingsCard heading={t('settings.unowned.title')} intro={t('settings.unowned.intro')}>
      {!libraries.data && !libraries.error ? <Loading /> : null}
      <View role="group" aria-label={t('settings.unowned.libraries')}>
        {(libraries.data ?? []).map((l) => <Checkbox key={l.id} label={l.name} checked={has(l.id)} onChange={(on) => toggle(l.id, on)} />)}
      </View>
      <Meta>{chosen.length ? t('settings.unowned.on', { count: chosen.length }) : t('settings.unowned.off')}</Meta>
      <Actions>
        <SmallButton title={t('settings.unowned.save')} kind="primary" busy={busy} disabled={sameSet(saved.map(norm), chosen.map(norm))} onPress={() => void save()} />
        {!previewing ? <SmallButton title={t('settings.unowned.preview')} icon="eye-outline" disabled={saved.length === 0} onPress={() => setPreviewing(true)} /> : null}
      </Actions>
      {previewing ? <Preview onClose={() => setPreviewing(false)} /> : null}
    </SettingsCard>
  );
}
