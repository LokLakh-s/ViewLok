// The bad media reported (lib/badMedia.ts, 12/11/2026), one card each: the poster, the title (a link to it), why and
// by whom, the pack's other episodes, the word left, where it stands (another looked for, replaced, undone) and
// « Annuler » for those who may. Réglages › Médias signalés shows the member's; Modération everyone's, with the torrent.

import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { t } from '@/i18n';
import { badMediaApi, badMediaTitle, episodeCode, reasonKey, type BadMediaReport } from '@/lib/badMedia';
import { formatDate } from '@/lib/jellycrowd/format';
import { posterUrl } from '@/lib/jellycrowd/images';
import { titleHref } from '@/lib/jellycrowd/routes';
import { itemHref } from '@/lib/routes';
import { Badge, type Tone } from '../admin/controls';
import { Button } from '../kit';
import { LinkBox } from '../LinkBox';
import { useWide } from '../layout';
import { Confirm } from '../jellycrowd/member/Confirm';
import { colors, font, radius, space } from '../theme';

const POSTER = { width: 56, height: 84 };

function statusOf(r: BadMediaReport): { text: string; tone: Tone } {
  if (r.Status === 'replaced') return { text: t('badMedia.screen.status.replaced', { date: formatDate(r.ReplacedAt) }), tone: 'accent' };
  if (r.Status === 'cancelled') {
    return { text: r.CancelledBy ? t('badMedia.screen.status.cancelledBy', { name: r.CancelledBy }) : t('badMedia.screen.status.cancelled'), tone: 'neutral' };
  }
  return { text: t('badMedia.screen.status.searching'), tone: 'gold' };
}

function ReportCard({ r, onUndo }: { r: BadMediaReport; onUndo(r: BadMediaReport): void }) {
  const title = badMediaTitle(r);
  const status = statusOf(r);
  const poster = posterUrl(r.PosterPath, 112);
  // An episode opens its series (still there); a movie its title (in the library again once replaced).
  const href = r.MediaType === 'tv' && r.SeriesItemId ? itemHref(r.SeriesItemId) : titleHref(r.MediaType, r.TmdbId);
  const others = r.Others.map(episodeCode).filter(Boolean);
  const dim = { color: colors.textDim, fontSize: font.small, lineHeight: 19 } as const;
  const wide = useWide();
  const undo = r.CanUndo ? (
    <Button kind="secondary" icon="arrow-undo-outline" title={t('badMedia.screen.undo')} label={t('badMedia.screen.undoLabel', { title })} onPress={() => onUndo(r)} />
  ) : null;
  return (
    <View style={{ flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
      backgroundColor: colors.surface, opacity: r.Status === 'cancelled' ? 0.8 : 1 }}>
      <View style={{ ...POSTER, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceHigh }}>
        {poster ? <Image source={{ uri: poster }} style={POSTER} accessibilityIgnoresInvertColors /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <LinkBox href={href} label={t('badMedia.screen.open', { title })}>
            <Text numberOfLines={2} style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
          </LinkBox>
          <Badge text={status.text} tone={status.tone} />
        </View>
        <Text style={{ color: colors.text, fontSize: font.small, lineHeight: 19 }}>
          {t(reasonKey(r.Reason))}
          {others.length ? <Text style={dim}>{` · ${t('badMedia.screen.with', { list: others.join(', ') })}`}</Text> : null}
        </Text>
        <Text style={dim}>
          {r.ByMe ? t('badMedia.screen.byMe', { date: formatDate(r.ReportedAt) }) : t('badMedia.screen.byOther', { name: r.ReportedBy, date: formatDate(r.ReportedAt) })}
        </Text>
        {r.Note ? <Text style={{ ...dim, fontStyle: 'italic' }}>{t('badMedia.screen.note', { note: r.Note })}</Text> : null}
        {r.Torrent ? <Text selectable style={{ ...dim, fontSize: font.small - 1 }}>{t('badMedia.admin.torrent', { name: r.Torrent })}</Text> : null}
        {r.Pending && r.Status === 'searching' ? <Text style={{ ...dim, color: colors.gold }}>{t('badMedia.admin.pending')}</Text> : null}
        {r.Error && r.Status === 'searching' ? <Text style={{ ...dim, color: colors.danger }}>{t('badMedia.admin.error', { error: r.Error })}</Text> : null}
        {undo && !wide ? <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: space.xs }}>{undo}</View> : null}
      </View>
      {/* A wide screen: beside the card's lines, rather than under them. */}
      {undo && wide ? <View style={{ justifyContent: 'center' }}>{undo}</View> : null}
    </View>
  );
}

/** The cards, and the undo's question; `onChanged` gets the report as it is now. */
export function BadMediaList({ reports, onChanged, notify }: {
  reports: BadMediaReport[];
  onChanged(r: BadMediaReport): void;
  notify(text: string, tone?: 'ok' | 'error'): void;
}) {
  const [asking, setAsking] = useState<BadMediaReport | null>(null);
  const [busy, setBusy] = useState(false);
  const undo = async () => {
    if (!asking) return;
    setBusy(true);
    try {
      const { Report } = await badMediaApi.undo(asking.Id);
      onChanged(Report);
      notify(t('badMedia.screen.undone'));
    } catch {
      notify(t('badMedia.screen.undoFailed'), 'error');
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };
  return (
    <View style={{ gap: space.md }}>
      {reports.map((r) => <ReportCard key={r.Id} r={r} onUndo={setAsking} />)}
      {asking ? (
        <Confirm title={t('badMedia.screen.undoTitle')} busy={busy}
          text={t(asking.Status === 'replaced' ? 'badMedia.screen.undoReplaced' : 'badMedia.screen.undoSearching', { title: badMediaTitle(asking) })}
          confirm={t('badMedia.screen.undoConfirm')} cancel={t('badMedia.screen.undoKeep')} onConfirm={() => void undo()} onCancel={() => setAsking(null)} />
      ) : null}
    </View>
  );
}
