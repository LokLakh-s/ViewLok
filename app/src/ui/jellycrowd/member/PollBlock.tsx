// One poll, as JellyCrowd's header draws it (Web/header.js, buildPollBlock): the ballot
// while the member may still answer and has not (one or several choices, the reminder
// that the administrator sees the answer), then the result (the bars when the tally is
// theirs to see), "Changer ma réponse" while the poll is open.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { JellyCrowdError } from '@/lib/jellycrowd/client';
import { pollBarPercent, pollSelectionValid, pollToggleSelection, voteRefusal, type PollViewDto } from '@/lib/jellycrowd/polls';
import { Button, type PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';

function metaLine(poll: PollViewDto): string {
  const bits: string[] = [];
  if (!poll.Open) bits.push(t('member.polls.closed'));
  else if (poll.ClosesAt) bits.push(t('member.polls.closesOn', { date: new Date(poll.ClosesAt).toLocaleString() }));
  if (poll.ResultsVisible) bits.push(t('member.polls.voters', { count: poll.TotalVotes }));
  return bits.join(' · ');
}

export function PollBlock({ poll, onVote, onLater, onDone }: {
  poll: PollViewDto;
  onVote(optionIds: readonly string[]): Promise<PollViewDto>;
  /** In the takeover: "Plus tard". */
  onLater?(): void;
  /** In the takeover: "Fermer" once answered. */
  onDone?(): void;
}) {
  const [editing, setEditing] = useState(poll.CanVote && !poll.Voted);
  const [selected, setSelected] = useState<string[]>(poll.MyOptionIds ?? []);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = metaLine(poll);

  const vote = async () => {
    if (!pollSelectionValid(poll, selected)) {
      setError(t('member.polls.pickOne'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      const updated = await onVote(selected);
      setSelected(updated.MyOptionIds ?? []);
      setEditing(false);
    } catch (e) {
      setError(t(`member.polls.errors.${voteRefusal(e instanceof JellyCrowdError ? e.status : null)}` as Key));
    } finally {
      setSending(false);
    }
  };

  return (
    <View role="group" aria-label={poll.Question} style={{ gap: space.sm }}>
      <Text style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700', lineHeight: 22 }}>{poll.Question}</Text>
      {meta ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{meta}</Text> : null}
      {editing ? (
        <View style={{ gap: space.sm }}>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t(poll.MultiChoice ? 'member.polls.multi' : 'member.polls.single')}</Text>
          <View role={poll.MultiChoice ? 'group' : 'radiogroup'} aria-label={poll.Question} style={{ gap: space.xs }}>
            {poll.Options.map((o) => {
              const on = selected.includes(o.Id);
              return (
                <Pressable key={o.Id} role={poll.MultiChoice ? 'checkbox' : 'radio'} aria-checked={on} accessibilityLabel={o.Text}
                  onPress={() => { setSelected((s) => pollToggleSelection(s, o.Id, poll.MultiChoice)); setError(null); }}
                  style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md,
                    borderRadius: radius.md, borderWidth: 1, borderColor: on ? colors.accent : colors.border, backgroundColor: hovered ? colors.surfaceHigh : colors.bg })}>
                  <Ionicons name={poll.MultiChoice ? (on ? 'checkbox' : 'square-outline') : (on ? 'radio-button-on' : 'radio-button-off')} size={18} color={on ? colors.accent : colors.textDim} />
                  <Text style={{ flex: 1, color: colors.text, fontSize: font.body }}>{o.Text}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={{ color: colors.textDim, fontSize: 12 }}>{t('member.polls.nominative')}</Text>
          {error ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small }}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'flex-end' }}>
            {onLater ? <Button kind="secondary" title={t('member.polls.later')} onPress={onLater} /> : null}
            <Button icon="checkmark" title={t('member.polls.vote')} busy={sending} onPress={() => void vote()} />
          </View>
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          {poll.Voted ? <Text role="status" style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>{t('member.polls.thanks')}</Text> : null}
          {poll.ResultsVisible ? (
            <View role="list" style={{ gap: space.sm }}>
              {poll.Options.map((o) => {
                const mine = (poll.MyOptionIds ?? []).includes(o.Id);
                const value = t('member.polls.result', { percent: o.Percent, votes: o.Votes });
                return (
                  <View key={o.Id} role="listitem" aria-label={`${o.Text} : ${value}${mine ? `, ${t('member.polls.mine')}` : ''}`} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', gap: space.sm }}>
                      <Text style={{ flex: 1, color: colors.text, fontSize: font.small, fontWeight: mine ? '700' : '400' }}>{mine ? '✓ ' : ''}{o.Text}</Text>
                      <Text style={{ color: colors.textDim, fontSize: font.small }}>{value}</Text>
                    </View>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
                      <View style={{ width: `${pollBarPercent(o)}%`, height: 6, backgroundColor: mine ? colors.accent : colors.textDim }} />
                    </View>
                  </View>
                );
              })}
            </View>
          ) : poll.Voted ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('member.polls.resultsHidden')}</Text> : null}
          {(poll.CanVote || onDone) && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'flex-end' }}>
              {poll.CanVote ? <Button kind="secondary" title={t('member.polls.changeAnswer')} onPress={() => setEditing(true)} /> : null}
              {onDone ? <Button title={t('member.common.close')} onPress={onDone} /> : null}
            </View>
          )}
        </View>
      )}
    </View>
  );
}
