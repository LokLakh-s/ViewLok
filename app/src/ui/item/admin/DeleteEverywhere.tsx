// « Supprimer partout » (ViewLok's server, decided 02/10/2026): what would go - the files, Radarr or Sonarr, whose
// requests - read from the server first (GET Maintenance/Items/{id}/Removal), then, once confirmed, the deletion
// (POST …/Remove). Offered only while ViewLok's server answers (ItemAdmin.tsx).
// On a selection too (asked 21/10/2026, the selection's bar, ui/selection/GridScope.tsx): every title's plan read first,
// then, once confirmed, the titles deleted one after the other (Radarr and Sonarr one call at a time); a title whose plan
// cannot be read stays and is said; a failure stops nothing else, is said with its title, and « Supprimer partout » again
// tries the ones left only.

import { useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { episodeCode, removalFailure, removalLines } from '@/lib/jellycrowd/admin/removal';
import type { RemovalPlanDto } from '@/lib/jellycrowd/admin/types';
import { jellyfin } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { useAsync } from '@/lib/useAsync';
import { SmallButton } from '../../admin/controls';
import { Message } from '../../jellycrowd/member/Fields';
import { Modal } from '../../jellycrowd/member/Modal';
import { colors, font, space } from '../../theme';

export function DeleteEverywhere({ itemId, title, onClose, onDone }: {
  itemId: string; title: string; onClose(): void;
  /** Deleted: what to tell. */
  onDone(text: string): void;
}) {
  const plan = useAsync((signal) => adminApi.removalPlan(jellyfin, itemId, signal), [itemId]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await adminApi.removeEverywhere(jellyfin, itemId);
      onDone(t('media.delete.done', { title }));
    } catch (err) {
      setFailure(removalFailure(err));
      setBusy(false);
    }
  };
  const inactive = plan.data ? !plan.data.Active : false;
  return (
    <Modal title={t('media.delete.title', { title })} onClose={onClose} closeLabel={t('media.delete.close')} width={560}>
      {!plan.data && !plan.error ? <ActivityIndicator color={colors.accent} accessibilityLabel={t('media.delete.loading')} /> : null}
      {plan.error ? <Message text={t('media.delete.loadFailed')} tone="error" /> : null}
      {plan.data ? (
        <View style={{ gap: space.sm }}>
          {removalLines(plan.data).map((line) => (
            <Text key={line} style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{line}</Text>
          ))}
          <Text style={{ color: colors.gold, fontSize: font.body, lineHeight: 22, fontWeight: '700' }}>{t('media.delete.final')}</Text>
        </View>
      ) : null}
      <Message text={inactive ? t('media.delete.inactive') : failure} tone={inactive ? 'warn' : 'error'} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('media.delete.cancel')} onPress={onClose} />
        <SmallButton title={t('media.delete.confirm')} kind="danger" icon="trash-outline" busy={busy} disabled={!plan.data || inactive}
          onPress={() => void submit()} />
      </View>
    </Modal>
  );
}

/** A title as the list says it: an episode or a season with its series. */
function itemLabel(item: BaseItem): string {
  if (item.Type === 'Episode' && item.ParentIndexNumber != null && item.IndexNumber != null) {
    return `${item.SeriesName ?? ''} · ${episodeCode(item.ParentIndexNumber, item.IndexNumber)} ${item.Name ?? ''}`.trim();
  }
  if (item.Type === 'Season') return `${item.SeriesName ?? ''} · ${item.Name ?? ''}`;
  return item.Name ?? '';
}

export function DeleteEverywhereMany({ items, skipped, onClose, onDone }: {
  /** The titles to delete, in the grid's order (those « Supprimer partout » applies to). */
  items: readonly BaseItem[];
  /** The selection's others, left alone. */
  skipped: number;
  /** Closed: whether something was deleted (the grid loads again). */
  onClose(deleted: boolean): void;
  /** All deleted: what to tell. */
  onDone(text: string): void;
}) {
  const ids = items.map((i) => i.Id).join(',');
  const plans = useAsync((signal) => Promise.allSettled(items.map((i) => adminApi.removalPlan(jellyfin, i.Id, signal))), [ids]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const [failures, setFailures] = useState<{ name: string; reason: string }[]>([]);
  // The titles whose plan was read and that are still there.
  const ready = useMemo(() => {
    const out: { item: BaseItem; plan: RemovalPlanDto }[] = [];
    plans.data?.forEach((r, i) => {
      if (r.status === 'fulfilled' && !deleted.has(items[i]!.Id)) out.push({ item: items[i]!, plan: r.value });
    });
    return out;
  }, [plans.data, items, deleted]);
  const unreadable = plans.data ? items.filter((_, i) => plans.data![i]!.status === 'rejected') : [];
  const inactive = ready.some((r) => !r.plan.Active);
  const submit = async () => {
    setBusy(true);
    setFailures([]);
    setProgress(0);
    const gone = new Set(deleted);
    const failed: { name: string; reason: string }[] = [];
    for (const { item } of ready) {
      try {
        await adminApi.removeEverywhere(jellyfin, item.Id);
        gone.add(item.Id);
      } catch (err) {
        failed.push({ name: itemLabel(item), reason: removalFailure(err) });
      }
      setProgress((n) => n + 1);
    }
    setDeleted(gone);
    setBusy(false);
    if (!failed.length) onDone(t('media.delete.manyDone', { count: gone.size }));
    else setFailures(failed);
  };
  return (
    <Modal title={t('media.delete.manyTitle', { count: items.length })} onClose={() => onClose(deleted.size > 0)} closeLabel={t('media.delete.close')} width={620}>
      {!plans.data ? <ActivityIndicator color={colors.accent} accessibilityLabel={t('media.delete.loading')} /> : null}
      {deleted.size > 0 ? <Message text={t('media.delete.manyPartial', { count: deleted.size })} tone="warn" /> : null}
      <View role="list" style={{ gap: space.md }}>
        {ready.map(({ item, plan }) => (
          <View role="listitem" key={item.Id} style={{ gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{itemLabel(item)}</Text>
            {removalLines(plan).map((line) => (
              <Text key={line} style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{line}</Text>
            ))}
          </View>
        ))}
      </View>
      {unreadable.length ? <Message text={t('media.delete.manyUnreadable', { count: unreadable.length, names: unreadable.map(itemLabel).join(', ') })} tone="warn" /> : null}
      {skipped > 0 ? <Message text={t('media.delete.manySkipped', { count: skipped })} tone="warn" /> : null}
      {ready.length ? <Text style={{ color: colors.gold, fontSize: font.body, lineHeight: 22, fontWeight: '700' }}>{t('media.delete.final')}</Text> : null}
      <Message text={inactive ? t('media.delete.inactive') : null} tone="warn" />
      {failures.length ? (
        <Message tone="error" text={[t('media.delete.manyFailed'), ...failures.map((f) => t('media.delete.failedLine', f))].join('\n')} />
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: space.sm }}>
        {busy ? <Text role="status" style={{ color: colors.textDim, fontSize: font.small }}>{t('media.delete.progress', { done: progress, count: ready.length })}</Text> : null}
        <SmallButton title={t('media.delete.cancel')} onPress={() => onClose(deleted.size > 0)} disabled={busy} />
        <SmallButton title={t('media.delete.confirmMany', { count: ready.length })} kind="danger" icon="trash-outline" busy={busy}
          disabled={!ready.length || inactive} onPress={() => void submit()} />
      </View>
    </Modal>
  );
}
