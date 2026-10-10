// "Ajouter à mes médias" on a title's page: a round button of the action row (a film, a
// series), an entry of a season's menu (a season). It asks first, saying what it means
// (the title counts in the quota at its real size), then says what happened at the bottom
// of the window. Offered as JellyCrowd offers it (Web/catalog.js, Web/header.js
// buildDetailClaim): not when the member owns it already, disabled with the reason when
// the quota is full.

import { useState } from 'react';
import { View } from 'react-native';
import { t, type Key } from '@/i18n';
import type { ClaimOutcome, ClaimTarget } from '@/lib/jellycrowd/requestActions';
import { claimTitle } from '@/lib/titleData';
import { Body, Button } from '../kit';
import { Message } from '../jellycrowd/member/Fields';
import { Modal } from '../jellycrowd/member/Modal';
import { colors, space } from '../theme';
import { ActionIcon } from './Actions';
import { useTitleNotice } from './Shell';

type Done = Extract<ClaimOutcome, 'added' | 'already'>;

/** Asks, then adds (lib/titleData.ts, claimTitle); stays open on a refusal, with the reason. */
export function ClaimDialog({ target, onClose, onDone }: { target: ClaimTarget; onClose(): void; onDone(outcome: Done): void }) {
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<Key | null>(null);
  const season = target.season;
  const send = async () => {
    setSending(true);
    setRefusal(null);
    const outcome = await claimTitle(target);
    setSending(false);
    if (outcome === 'added' || outcome === 'already') onDone(outcome);
    else setRefusal(`member.claim.${outcome}` as Key);
  };
  return (
    <Modal title={t(season != null ? 'title.claim.confirmSeasonTitle' : 'title.claim.confirmTitle', { n: season ?? '' })} onClose={onClose} width={480}
      closeLabel={t('member.common.close')}>
      <Body>{t(season != null ? 'title.claim.whatSeason' : 'title.claim.what', { title: target.title, n: season ?? '' })}</Body>
      <Body dim>{t('member.claim.note')}</Body>
      {refusal ? <Message text={t(refusal)} tone="error" /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'flex-end' }}>
        <Button kind="secondary" title={t('member.common.cancel')} onPress={onClose} />
        <Button icon="library-outline" title={t('title.claim.confirm')} label={t('title.claim.confirm')} busy={sending} onPress={() => void send()} />
      </View>
    </Modal>
  );
}

/**
 * The flow around a claim: open it for a target, then the toast (claimTitle asks the quota
 * again and tells the page's other claims). `onClaimed`: what the caller reloads.
 */
export function useClaimFlow(onClaimed?: () => void) {
  const notify = useTitleNotice();
  const [target, setTarget] = useState<ClaimTarget | null>(null);
  const [done, setDone] = useState<readonly string[]>([]);
  const keyOf = (c: ClaimTarget) => `${c.mediaType}:${c.tmdbId}:${c.season ?? ''}`;
  const dialog = target ? (
    <ClaimDialog target={target} onClose={() => setTarget(null)}
      onDone={(outcome) => {
        setDone((d) => [...d, keyOf(target)]);
        setTarget(null);
        notify(t(outcome === 'added' ? 'member.claim.added' : 'member.claim.already'));
        onClaimed?.();
      }} />
  ) : null;
  return { open: setTarget, dialog, isDone: (c: ClaimTarget) => done.includes(keyOf(c)) };
}

/**
 * The row's round button. `owned`: the member has it (or a whole series covering it) - then
 * nothing, unless it was just added here ("Dans tes médias"). `quotaFull`: disabled.
 */
export function ClaimAction({ target, owned, quotaFull, flow, sayOwned = false }: {
  target: ClaimTarget;
  owned: boolean;
  quotaFull: boolean;
  flow: ReturnType<typeof useClaimFlow>;
  /** Owned already: say so ("Déjà dans tes médias", as the catalogue's page does) rather than nothing. */
  sayOwned?: boolean;
}) {
  if (flow.isDone(target)) return <ActionIcon icon="checkmark-circle" label={t('title.actions.claimDone')} tint={colors.accent} inert />;
  if (owned) return sayOwned ? <ActionIcon icon="checkmark-circle" label={t('member.claim.already')} tint={colors.accent} inert /> : null;
  return (
    <ActionIcon icon="library-outline" label={t('member.claim.add')} disabled={quotaFull}
      hint={quotaFull ? t('member.claim.blocked') : t('member.claim.note')} onPress={() => flow.open(target)} />
  );
}
