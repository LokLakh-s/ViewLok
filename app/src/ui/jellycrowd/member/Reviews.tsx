// The reviews of a title (catalogue page or library page), as JellyCrowd shows them
// (Web/catalog.js, buildCommentsSection; Web/header.js, buildDetailReviewsPanel): the
// members' average, then everyone's reviews, anonymous unless the admin shows the authors.
// "Donner mon avis" (or "Modifier mon avis") opens a dialog: a note, an optional text;
// posting again updates it. Only when the admin turned reviews on, never for a child
// account (the caller decides, and asks them: lib/titleData.ts, useReviews).
//
// On a catalogue title's page, an administrator also hides or deletes each review in place
// (catalog.js, renderReviews and commentAction; A-126): hiding takes it out for the members
// (it can be shown again from Administration, Moderation), deleting asks first.

import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { num, t } from '@/i18n';
import { EMPTY_REVIEWS, MAX_REVIEW_LENGTH, myReview, type MediaReviewsDto, type ReviewView } from '@/lib/jellycrowd/comments';
import { formatDate } from '@/lib/jellycrowd/format';
import type { CatalogMediaType } from '@/lib/jellycrowd/types';
import { deleteMyReview, moderateReview as moderateOne, postReview } from '@/lib/titleData';
import type { AsyncState } from '@/lib/useAsync';
import { Body, Button, type PressState } from '../../kit';
import { useWide } from '../../layout';
import { colors, font, pill, radius, space } from '../../theme';
import { TitleSection } from '../../title/Sections';
import { Confirm } from './Confirm';
import { Message, TextButton, TextField, type Tone } from './Fields';
import { Modal } from './Modal';
import { StarInput, StarRow } from './Stars';

/** The name a review goes by, as its row shows it. */
const authorOf = (review: ReviewView) => (review.Mine ? t('member.reviews.mine') : review.UserName || t('member.reviews.anonymous'));

/** An administrator's actions on a review: hide it, delete it. */
interface Moderation {
  busy: boolean;
  hide(review: ReviewView): void;
  remove(review: ReviewView): void;
}

function ReviewRow({ review, onDelete, deleting, moderation, width }: {
  review: ReviewView; onDelete?(): void; deleting: boolean; moderation?: Moderation; width: string;
}) {
  const who = authorOf(review);
  return (
    <View role="listitem" aria-label={`${who}, ${t('member.reviews.rating', { value: review.Rating })}`} style={{ width: width as `${number}%`, padding: space.xs }}>
      <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1,
        borderColor: review.Mine ? `${colors.accent}55` : colors.border, height: '100%' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
          <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
            backgroundColor: review.Mine ? `${colors.accent}33` : colors.surfaceHigh }}>
            <Text style={{ color: review.Mine ? colors.accent : colors.textDim, fontSize: font.small, fontWeight: '800' }}>{who.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={{ gap: 2, flexShrink: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <Text style={{ color: review.Mine ? colors.accent : colors.text, fontSize: font.small, fontWeight: '700' }}>{who}</Text>
              {review.Friend ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: `${colors.accent}22` }}>
                  <Ionicons name="people" size={11} color={colors.accent} />
                  <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('member.reviews.friend')}</Text>
                </View>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              {review.Rating > 0 && <StarRow value={review.Rating} size={13} />}
              {review.CreatedAt ? <Text style={{ color: colors.textDim, fontSize: 12 }}>{formatDate(review.CreatedAt)}</Text> : null}
            </View>
          </View>
          {moderation ? (
            <View style={{ marginLeft: 'auto', flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <TextButton title={t('explore.moderation.hide')} label={t('explore.moderation.hideLabel', { who })} icon="eye-off-outline"
                disabled={moderation.busy} onPress={() => moderation.hide(review)} />
              <TextButton title={t('explore.moderation.delete')} label={t('explore.moderation.deleteLabel', { who })} icon="trash-outline" danger
                disabled={moderation.busy} onPress={() => moderation.remove(review)} />
            </View>
          ) : onDelete ? <View style={{ marginLeft: 'auto' }}><TextButton title={t('member.reviews.deleteMine')} icon="trash-outline" danger disabled={deleting} onPress={onDelete} /></View> : null}
        </View>
        {review.Text ? <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{review.Text}</Text> : null}
      </View>
    </View>
  );
}

/** "Donner mon avis": a note (required), a text, posted; the dialog closes once it went through. */
function ReviewDialog({ mine, mediaType, tmdbId, title, onClose, onPosted }: {
  mine: ReviewView | null; mediaType: CatalogMediaType; tmdbId: number; title: string; onClose(): void; onPosted(): void;
}) {
  const [rating, setRating] = useState(mine?.Rating ?? 0);
  const [text, setText] = useState(mine?.Text ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  const post = async () => {
    if (rating < 1) {
      setMessage({ text: t('member.reviews.ratingRequired'), tone: 'warn' });
      return;
    }
    setBusy(true);
    setMessage(null);
    const outcome = await postReview({ mediaType, tmdbId, title, text, rating });
    setBusy(false);
    if (outcome === 'posted') onPosted();
    else setMessage({ text: t(outcome === 'off' ? 'member.reviews.off' : 'member.reviews.failed'), tone: 'error' });
  };
  return (
    <Modal title={t('title.reviews.dialog', { title })} onClose={onClose} closeLabel={t('member.common.close')}>
      <View style={{ gap: space.sm }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{t('member.reviews.yours')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
          <StarInput value={rating} onChange={(v) => { setRating(v); setMessage(null); }} size={34} />
          {rating > 0 ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('member.reviews.rating', { value: rating })}</Text> : null}
        </View>
      </View>
      <TextField label={t('member.reviews.textLabel')} value={text} onChange={setText} placeholder={t('member.reviews.placeholder')} multiline maxLength={MAX_REVIEW_LENGTH} />
      <Body dim>{t('member.reviews.note')}</Body>
      <Message text={message?.text ?? null} tone={message?.tone} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'flex-end' }}>
        <Button kind="secondary" title={t('member.common.cancel')} onPress={onClose} />
        <Button icon="star" title={t(mine ? 'member.reviews.update' : 'member.reviews.submit')} busy={busy} onPress={() => void post()} />
      </View>
    </Modal>
  );
}

interface PanelProps {
  mediaType: CatalogMediaType;
  tmdbId: number;
  title: string;
}

/**
 * The reviews of a title, from an answer the page already asked for (the page's header
 * shows the members' average too). `moderate`: the viewer is an administrator, who hides
 * or deletes any review here.
 */
export function ReviewsView({ reviews, mediaType, tmdbId, title, moderate = false }: PanelProps & {
  reviews: AsyncState<MediaReviewsDto | null>;
  moderate?: boolean;
}) {
  const wide = useWide();
  const dto = reviews.data ?? EMPTY_REVIEWS;
  const mine = myReview(reviews.data);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  const [moderating, setModerating] = useState(false);
  const [deleting, setDeleting] = useState<ReviewView | null>(null);
  // A new title: no word left from the last one.
  useEffect(() => { setMessage(null); }, [mediaType, tmdbId]);

  // Reviews are best-effort: a failure (or reviews turned off meanwhile) leaves the section out.
  if (!reviews.data) return null;

  const remove = async (id: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await deleteMyReview(id);
      setMessage({ text: t('member.reviews.deleted'), tone: 'ok' });
      reviews.reload();
    } catch {
      setMessage({ text: t('member.common.failed'), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  // The administrator's Hide / Delete (CommentsController: {id}/Hide, {id}/Delete, 204), then the list again.
  const moderateReview = async (review: ReviewView, action: 'Hide' | 'Delete') => {
    setModerating(true);
    setMessage(null);
    try {
      await moderateOne(review.Id, action);
      setMessage({ text: t(action === 'Hide' ? 'explore.moderation.hidden' : 'explore.moderation.deleted'), tone: 'ok' });
      reviews.reload();
    } catch {
      setMessage({ text: t('explore.moderation.failed'), tone: 'error' });
    } finally {
      setDeleting(null);
      setModerating(false);
    }
  };
  const moderation: Moderation | undefined = moderate
    ? { busy: moderating, hide: (r) => void moderateReview(r, 'Hide'), remove: (r) => setDeleting(r) }
    : undefined;

  const average = dto.Count > 0 ? num(dto.Average, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : null;
  const write = (
    <Pressable accessibilityRole="button" onPress={() => { setMessage(null); setWriting(true); }}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.lg, borderRadius: pill(999),
        borderWidth: 1, borderColor: hovered ? colors.accent : colors.border, backgroundColor: hovered ? colors.surfaceHigh : colors.surface, opacity: pressed ? 0.85 : 1,
      })}>
      <Ionicons name={mine ? 'create-outline' : 'star-outline'} size={17} color={colors.text} />
      <Text style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '700' }}>{t(mine ? 'title.reviews.edit' : 'title.reviews.write')}</Text>
    </Pressable>
  );
  return (
    <TitleSection title={t('member.reviews.title')} aside={write}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
        {average ? (
          <>
            <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -0.5 }}>{average}</Text>
            <View style={{ gap: 4 }}>
              <StarRow value={dto.Average} size={18} />
              <Text style={{ color: colors.textDim, fontSize: font.small }}>
                {t('member.reviews.average', { average, count: t('member.reviews.count', { count: dto.Count }) })}
              </Text>
            </View>
          </>
        ) : <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('member.reviews.none')}</Text>}
      </View>
      <Message text={message?.text ?? null} tone={message?.tone} />
      {dto.Reviews.length > 0 && (
        <View role="list" aria-label={t('member.reviews.list')} style={{ flexDirection: 'row', flexWrap: 'wrap', margin: -space.xs }}>
          {dto.Reviews.map((r) => (
            <ReviewRow key={r.Id} review={r} width={wide ? '50%' : '100%'} deleting={busy}
              onDelete={r.Mine ? () => void remove(r.Id) : undefined} moderation={moderation} />
          ))}
        </View>
      )}
      {writing ? (
        <ReviewDialog mine={mine} mediaType={mediaType} tmdbId={tmdbId} title={title} onClose={() => setWriting(false)}
          onPosted={() => { setWriting(false); setMessage({ text: t('member.reviews.posted'), tone: 'ok' }); reviews.reload(); }} />
      ) : null}
      {deleting ? (
        <Confirm title={t('explore.moderation.confirmTitle')} text={t('explore.moderation.confirmText', { who: authorOf(deleting) })}
          confirm={t('explore.moderation.confirm')} busy={moderating}
          onConfirm={() => void moderateReview(deleting, 'Delete')} onCancel={() => setDeleting(null)} />
      ) : null}
    </TitleSection>
  );
}
