// "Modération": members' problem reports (resolve with an optional note, delete) and
// their reviews (hide, show, delete). As JellyCrowd's admin page (Web/admin.js
// renderReports, renderReviews): open reports first and oldest first, reviews newest first,
// each review's title a link to its TMDB page. A report filed from a library page (JellyCrowd 1.11)
// names its season or episode ("Dark · S2E5") and opens that page.

import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { formatDayTime } from '@/lib/jellycrowd/admin/dates';
import {
  orderReports, removeById, replaceById, reportCounts, reportTitle, reportType, resolvePayload, reviewTitle,
  REPORT_FILTERS, type ReportFilter,
} from '@/lib/jellycrowd/admin/moderation';
import type { MediaReport, ModeratedReviewDto } from '@/lib/jellycrowd/admin/types';
import { jellyfin } from '@/lib/jellyfin';
import { itemHref } from '@/lib/routes';
import { useAsync } from '@/lib/useAsync';
import { Loading } from '../../kit';
import { LinkBox } from '../../LinkBox';
import { colors, font, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Actions, Badge, Card, ChoiceChips, Meta, SmallButton, TextField } from '../controls';
import { useNotice } from '../Notice';
import { Empty, LoadError, Paged, useMembers } from '../Shell';
import { TmdbTitle } from '../TmdbTitle';
import { useActions } from '../useActions';

function ReportCard({ report, author, busy, onResolve, onDelete }: {
  report: MediaReport;
  author: string;
  busy: boolean;
  onResolve(note: string): void;
  onDelete(): void;
}) {
  const [note, setNote] = useState('');
  const title = reportTitle(report, t('admin.moderation.reports.general'));
  const heading = <Text style={{ color: report.ItemId ? colors.accent : colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{title}</Text>;
  return (
    <Card label={title} dim={report.Resolved}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        {report.ItemId
          ? <LinkBox href={itemHref(report.ItemId)} label={t('admin.moderation.reports.openItem', { title })}>{heading}</LinkBox>
          : heading}
        {report.Resolved && <Badge tone="accent" text={`✓ ${t('admin.moderation.reports.resolvedMark')}`} />}
      </View>
      <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{report.Message}</Text>
      <Meta>{[t(`admin.moderation.reports.types.${reportType(report.Type)}`), author, formatDayTime(report.CreatedAt)].filter(Boolean).join(' · ')}</Meta>
      {report.AdminResponse ? <Meta>↳ {report.AdminResponse}</Meta> : null}
      {!report.Resolved && (
        <TextField label={t('admin.moderation.reports.noteLabel', { title })} hideLabel placeholder={t('admin.moderation.reports.notePlaceholder')}
          value={note} onChangeText={setNote} />
      )}
      <Actions>
        {!report.Resolved && (
          <SmallButton title={t('admin.moderation.reports.resolve')} kind="ok" icon="checkmark-done" busy={busy} disabled={busy}
            label={`${t('admin.moderation.reports.resolve')} : ${title}`} onPress={() => onResolve(note)} />
        )}
        <SmallButton title={t('admin.moderation.reports.delete')} kind="danger" icon="trash-outline" disabled={busy}
          label={`${t('admin.moderation.reports.delete')} : ${title}`} onPress={onDelete} />
      </Actions>
    </Card>
  );
}

/**
 * `Elsewhere`: where the new ones go (a brick's « Donner mon avis », bricks/types.ts FeedbackSource), said above; what is
 * left here (from before, or what the brick could not take) stays listed while there is any.
 */
export function Reports({ filter, onFilter, Elsewhere }: { filter: ReportFilter; onFilter(next: ReportFilter): void; Elsewhere?: ComponentType }) {
  const load = useAsync((signal) => adminApi.reports(jellyfin, signal), []);
  const [reports, setReports] = useState<MediaReport[] | null>(null);
  const { nameOf } = useMembers();
  const notice = useNotice();
  const confirm = useConfirm();
  const actions = useActions(notice.show);
  useEffect(() => { if (load.data) setReports(load.data); }, [load.data]);
  const shown = useMemo(() => orderReports(reports ?? [], filter), [reports, filter]);
  if (Elsewhere && !reports?.length) return <Elsewhere />;
  if (!reports) return load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />;

  const counts = reportCounts(reports);
  // The account's current name when known, else the one captured with the report.
  const authorOf = (r: MediaReport) => { const n = nameOf(r.UserId); return n === t('admin.common.unknownMember') ? r.UserName || n : n; };
  const titleOf = (r: MediaReport) => reportTitle(r, t('admin.moderation.reports.general'));

  const resolve = (report: MediaReport, note: string) => void actions.run(report.Id, () => adminApi.resolveReport(jellyfin, report.Id, resolvePayload(note)),
    (updated) => {
      setReports((list) => replaceById(list ?? [], updated ?? { ...report, Resolved: true }));
      return t('admin.moderation.reports.resolved', { name: authorOf(report) });
    });

  const remove = async (report: MediaReport) => {
    const ok = await confirm.ask({
      title: t('admin.moderation.reports.deleteTitle'),
      message: t('admin.moderation.reports.deleteMessage', { name: authorOf(report), title: titleOf(report) }),
      confirmLabel: t('admin.moderation.reports.delete'),
      danger: true,
    });
    if (!ok) return;
    await actions.run(report.Id, () => adminApi.deleteReport(jellyfin, report.Id), () => {
      setReports((list) => removeById(list ?? [], report.Id));
      return t('admin.moderation.reports.deleted');
    });
  };

  return (
    <View style={{ gap: space.lg }}>
      {Elsewhere ? <Elsewhere /> : null}
      <ChoiceChips label={t('admin.moderation.reports.filterLabel')} value={filter}
        options={REPORT_FILTERS.map((f) => ({ value: f, label: t(`admin.moderation.reports.filters.${f}`, { count: counts[f] }) }))}
        onChange={onFilter} />
      {shown.length === 0
        ? <Empty>{filter === 'open' && reports.length ? t('admin.moderation.reports.emptyOpen') : t('admin.moderation.reports.empty')}</Empty>
        : <Paged items={shown} resetKey={filter} render={(r) => (
          <ReportCard key={r.Id} report={r} author={authorOf(r)} busy={actions.isBusy(r.Id)}
            onResolve={(note) => resolve(r, note)} onDelete={() => void remove(r)} />
        )} />}
      {confirm.element}
      {notice.element}
    </View>
  );
}

const typeLabel = (mediaType: string) => t(mediaType === 'tv' ? 'admin.common.tv' : 'admin.common.movie');

function ReviewCard({ review, busy, onToggle, onDelete }: { review: ModeratedReviewDto; busy: boolean; onToggle(): void; onDelete(): void }) {
  const title = reviewTitle(review, typeLabel);
  return (
    <Card label={title} dim={review.Hidden}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        {/* The title leads to its TMDB page (Web/admin.js moderationRow, tmdbLink). */}
        <TmdbTitle mediaType={review.MediaType} tmdbId={review.TmdbId} text={title} />
        {review.Rating > 0 && (
          <Text accessibilityLabel={t('admin.moderation.reviews.ratingLabel', { rating: review.Rating })} style={{ color: colors.gold, fontSize: font.body, fontWeight: '700' }}>
            {t('admin.moderation.reviews.rating', { rating: review.Rating })}
          </Text>
        )}
        {review.Hidden && <Badge tone="danger" text={t('admin.moderation.reviews.hidden')} />}
      </View>
      <Meta>{[review.UserName || '-', formatDayTime(review.CreatedAt)].filter(Boolean).join(' · ')}</Meta>
      {review.Text ? <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{review.Text}</Text> : null}
      <Actions>
        <SmallButton title={review.Hidden ? t('admin.moderation.reviews.show') : t('admin.moderation.reviews.hide')}
          icon={review.Hidden ? 'eye-outline' : 'eye-off-outline'} busy={busy} disabled={busy}
          label={`${review.Hidden ? t('admin.moderation.reviews.show') : t('admin.moderation.reviews.hide')} : ${title}, ${review.UserName}`} onPress={onToggle} />
        <SmallButton title={t('admin.moderation.reviews.delete')} kind="danger" icon="trash-outline" disabled={busy}
          label={`${t('admin.moderation.reviews.delete')} : ${title}, ${review.UserName}`} onPress={onDelete} />
      </Actions>
    </Card>
  );
}

export function Reviews() {
  const load = useAsync((signal) => adminApi.comments(jellyfin, signal), []);
  const [reviews, setReviews] = useState<ModeratedReviewDto[] | null>(null);
  const notice = useNotice();
  const confirm = useConfirm();
  const actions = useActions(notice.show);
  useEffect(() => { if (load.data) setReviews(load.data); }, [load.data]);
  if (!reviews) return load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />;

  const toggle = (review: ModeratedReviewDto) => void actions.run(review.Id,
    () => adminApi.moderateComment(jellyfin, review.Id, review.Hidden ? 'Show' : 'Hide'),
    () => {
      setReviews((list) => replaceById(list ?? [], { ...review, Hidden: !review.Hidden }));
      return review.Hidden ? t('admin.moderation.reviews.shownDone') : t('admin.moderation.reviews.hiddenDone');
    });

  const remove = async (review: ModeratedReviewDto) => {
    const ok = await confirm.ask({
      title: t('admin.moderation.reviews.deleteTitle'),
      message: t('admin.moderation.reviews.deleteMessage', { name: review.UserName || '-', title: reviewTitle(review, typeLabel) }),
      confirmLabel: t('admin.moderation.reviews.delete'),
      danger: true,
    });
    if (!ok) return;
    await actions.run(review.Id, () => adminApi.moderateComment(jellyfin, review.Id, 'Delete'), () => {
      setReviews((list) => removeById(list ?? [], review.Id));
      return t('admin.moderation.reviews.deletedDone');
    });
  };

  return (
    <View style={{ gap: space.lg }}>
      <Meta>{t('admin.moderation.reviews.subtitle')}</Meta>
      {reviews.length === 0
        ? <Empty>{t('admin.moderation.reviews.empty')}</Empty>
        : <Paged items={reviews} resetKey="" render={(r) => (
          <ReviewCard key={r.Id} review={r} busy={actions.isBusy(r.Id)} onToggle={() => toggle(r)} onDelete={() => void remove(r)} />
        )} />}
      {confirm.element}
      {notice.element}
    </View>
  );
}
