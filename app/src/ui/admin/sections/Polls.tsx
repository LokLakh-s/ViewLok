// "Sondages": every poll with its full result (who voted what, who has not answered),
// create, edit (before the first vote only), close, reopen, delete. As JellyCrowd's admin
// page (Web/admin.js renderPolls); the audience is picked among JellyCrowd's groups. Each
// change is told to the navigation's polls at once (useFeed.ts, refreshPolls).

import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { formatDayTime } from '@/lib/jellycrowd/admin/dates';
import { replaceById, removeById } from '@/lib/jellycrowd/admin/moderation';
import { adminErrorMessage, adminFailure } from '@/lib/jellycrowd/admin/errors';
import { audienceNames, draftFromPoll, pollBarPercent, pollPayload, POLL_LIMITS, type PollDraft } from '@/lib/jellycrowd/admin/polls';
import type { GroupSummaryDto, PollAdminDto } from '@/lib/jellycrowd/admin/types';
import { refreshPolls } from '@/lib/jellycrowd/useFeed';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { ErrorText, IconButton, Loading } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Actions, Badge, Card, Checkbox, Heading, Meta, SmallButton, TextField } from '../controls';
import { useNotice } from '../Notice';
import { Empty, LoadError } from '../Shell';
import { useActions } from '../useActions';
import { Columns } from '../../Columns';
import { DateTimeField } from '../../jellycrowd/member/Pickers';

function PollCard({ poll, groups, busy, onEdit, onToggleClosed, onDelete }: {
  poll: PollAdminDto;
  groups: GroupSummaryDto[];
  busy: boolean;
  onEdit(): void;
  onToggleClosed(): void;
  onDelete(): void;
}) {
  const audience = audienceNames(poll.GroupIds, groups);
  // The open / closed state is the badge next to the question.
  const meta = [
    audience ? audience.join(', ') : t('admin.polls.everyone'),
    poll.ClosesAt ? t('admin.polls.closesOn', { date: formatDayTime(poll.ClosesAt) }) : null,
    t('admin.polls.voters', { count: poll.TotalVotes }),
    poll.MultiChoice ? t('admin.polls.multi') : null,
    poll.ShowResults ? null : t('admin.polls.resultsHidden'),
  ].filter(Boolean).join(' · ');
  return (
    <Card label={poll.Question}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Text style={{ flexShrink: 1, color: colors.text, fontSize: font.body + 2, fontWeight: '700' }}>{poll.Question}</Text>
        <Badge tone={poll.Open ? 'accent' : 'neutral'} text={poll.Open ? t('admin.polls.open') : t('admin.polls.closed')} />
      </View>
      <Meta>{meta}</Meta>
      <View style={{ gap: space.sm }}>
        {poll.Options.map((option) => (
          <View key={option.Id} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
              <Text style={{ flexShrink: 1, color: colors.text, fontSize: font.body }}>{option.Text}</Text>
              <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('admin.polls.result', { percent: option.Percent, votes: option.Votes })}</Text>
            </View>
            <View role="progressbar" aria-label={option.Text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pollBarPercent(option)}
              style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
              <View style={{ width: `${pollBarPercent(option)}%`, height: 6, backgroundColor: colors.accent }} />
            </View>
            {option.Voters.length > 0 && <Meta>{t('admin.polls.votersList', { names: option.Voters.join(', ') })}</Meta>}
          </View>
        ))}
      </View>
      {poll.NotVoted.length > 0 && <Meta>{t('admin.polls.notVoted', { names: poll.NotVoted.join(', ') })}</Meta>}
      <Actions>
        {poll.Editable && <SmallButton title={t('admin.polls.edit')} icon="create-outline" disabled={busy} label={`${t('admin.polls.edit')} : ${poll.Question}`} onPress={onEdit} />}
        <SmallButton title={poll.Closed ? t('admin.polls.reopen') : t('admin.polls.close')} icon={poll.Closed ? 'lock-open-outline' : 'lock-closed-outline'}
          busy={busy} disabled={busy} label={`${poll.Closed ? t('admin.polls.reopen') : t('admin.polls.close')} : ${poll.Question}`} onPress={onToggleClosed} />
        <SmallButton title={t('admin.polls.delete')} kind="danger" icon="trash-outline" disabled={busy} label={`${t('admin.polls.delete')} : ${poll.Question}`} onPress={onDelete} />
      </Actions>
    </Card>
  );
}

function PollEditor({ poll, groups, onSaved, onCancel, show }: {
  /** null: a new poll. */
  poll: PollAdminDto | null;
  groups: GroupSummaryDto[];
  onSaved(saved: PollAdminDto, created: boolean): void;
  onCancel(): void;
  show(text: string, tone?: 'ok' | 'error'): void;
}) {
  const [draft, setDraft] = useState<PollDraft>(() => draftFromPoll(poll));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<PollDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = async () => {
    const payload = pollPayload(draft, new Date());
    if (!payload.ok) {
      setError(t(`admin.polls.errors.${payload.error}`));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const saved = poll ? await adminApi.updatePoll(jellyfin, poll.Id, payload.body) : await adminApi.createPoll(jellyfin, payload.body);
      onSaved(saved, !poll);
    } catch (e) {
      // 409: someone voted since the list was loaded.
      if (adminFailure(e) === 'conflict') setError(t('admin.polls.errors.locked'));
      else show(adminErrorMessage(e, true), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ backgroundColor: colors.surface, borderColor: colors.accent, borderWidth: 1, borderRadius: radius.md, padding: space.lg, gap: space.md }}>
      <Heading level={3}>{poll ? t('admin.polls.editor.editTitle') : t('admin.polls.editor.newTitle')}</Heading>
      <TextField label={t('admin.polls.editor.question')} value={draft.question} onChangeText={(question) => set({ question })} autoFocus />
      <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.polls.editor.options')}</Text>
      {draft.options.map((option, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <View style={{ flex: 1 }}>
            <TextField label={t('admin.polls.editor.option', { n: i + 1 })} hideLabel placeholder={t('admin.polls.editor.option', { n: i + 1 })} value={option}
              onChangeText={(text) => set({ options: draft.options.map((o, j) => (j === i ? text : o)) })} />
          </View>
          <IconButton icon="close" size={36} label={t('admin.polls.editor.removeOption', { n: i + 1 })}
            onPress={() => set({ options: draft.options.filter((_, j) => j !== i) })} />
        </View>
      ))}
      {draft.options.length < POLL_LIMITS.maxOptions && (
        <View style={{ alignItems: 'flex-start' }}>
          <SmallButton title={t('admin.polls.editor.addOption')} icon="add" onPress={() => set({ options: [...draft.options, ''] })} />
        </View>
      )}
      <Checkbox label={t('admin.polls.editor.multi')} checked={draft.multiChoice} onChange={(multiChoice) => set({ multiChoice })} />
      <Checkbox label={t('admin.polls.editor.showResults')} checked={draft.showResults} onChange={(showResults) => set({ showResults })} />
      <View style={{ gap: space.xs }}>
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.polls.editor.deadline')}</Text>
        <DateTimeField bare label={t('admin.polls.editor.deadline')} value={draft.deadline} onChange={(deadline) => set({ deadline })} />
        <Text style={{ color: colors.textDim, fontSize: font.small - 1 }}>{t('admin.polls.editor.deadlineHint')}</Text>
      </View>
      {groups.length > 0 && (
        <View role="group" aria-label={t('admin.polls.editor.audience')} style={{ gap: space.xs }}>
          <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.polls.editor.audience')}</Text>
          {groups.map((g) => (
            <Checkbox key={g.Id} label={g.Name || g.Id} checked={draft.groupIds.includes(g.Id)}
              onChange={(on) => set({ groupIds: on ? [...draft.groupIds, g.Id] : draft.groupIds.filter((id) => id !== g.Id) })} />
          ))}
          <Meta>{t('admin.polls.editor.audienceHint')}</Meta>
        </View>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Actions>
        <SmallButton title={t('admin.common.cancel')} onPress={onCancel} disabled={saving} />
        <SmallButton title={poll ? t('admin.polls.editor.save') : t('admin.polls.editor.publish')} kind="primary" icon="send" busy={saving} onPress={() => void save()} />
      </Actions>
    </View>
  );
}

async function loadPolls(signal: AbortSignal): Promise<{ polls: PollAdminDto[]; groups: GroupSummaryDto[] }> {
  const [polls, groups] = await Promise.all([
    adminApi.polls(jellyfin, signal),
    // No groups (or no answer): the audience picker is left out, a poll's audience stays as it is.
    adminApi.groups(jellyfin, signal).then((g) => g.Groups ?? [], () => [] as GroupSummaryDto[]),
  ]);
  return { polls, groups };
}

export function Polls() {
  const load = useAsync(loadPolls, []);
  const [polls, setPolls] = useState<PollAdminDto[] | null>(null);
  const [editing, setEditing] = useState<PollAdminDto | 'new' | null>(null);
  const notice = useNotice();
  const confirm = useConfirm();
  const actions = useActions(notice.show);
  useEffect(() => { if (load.data) setPolls(load.data.polls); }, [load.data]);
  if (!polls || !load.data) return load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />;
  const groups = load.data.groups;

  const saved = (poll: PollAdminDto, created: boolean) => {
    setPolls((list) => (created ? [poll, ...(list ?? [])] : replaceById(list ?? [], poll)));
    setEditing(null);
    // The navigation's badge and the poll put in front of members: now, not within the minute.
    refreshPolls();
    notice.show(created ? t('admin.polls.published') : t('admin.polls.saved'));
  };

  const toggleClosed = (poll: PollAdminDto) => void actions.run(poll.Id, () => adminApi.setPollClosed(jellyfin, poll.Id, !poll.Closed), (updated) => {
    setPolls((list) => replaceById(list ?? [], updated));
    refreshPolls();
    return t(poll.Closed ? 'admin.polls.reopenedDone' : 'admin.polls.closedDone', { question: poll.Question });
  });

  const remove = async (poll: PollAdminDto) => {
    const ok = await confirm.ask({
      title: t('admin.polls.deleteTitle'),
      message: t('admin.polls.deleteMessage', { question: poll.Question }),
      confirmLabel: t('admin.polls.delete'),
      danger: true,
    });
    if (!ok) return;
    await actions.run(poll.Id, () => adminApi.deletePoll(jellyfin, poll.Id), () => {
      setPolls((list) => removeById(list ?? [], poll.Id));
      refreshPolls();
      if (editing !== 'new' && editing?.Id === poll.Id) setEditing(null);
      return t('admin.polls.deleted');
    });
  };

  return (
    <View style={{ gap: space.lg }}>
      <Meta>{t('admin.polls.hint')}</Meta>
      {editing
        ? <PollEditor key={editing === 'new' ? 'new' : editing.Id} poll={editing === 'new' ? null : editing} groups={groups}
          onSaved={saved} onCancel={() => setEditing(null)} show={notice.show} />
        : (
          <View style={{ alignItems: 'flex-start' }}>
            <SmallButton title={t('admin.polls.new')} kind="primary" icon="add" onPress={() => setEditing('new')} />
          </View>
        )}
      {polls.length === 0
        ? <Empty>{t('admin.polls.empty')}</Empty>
        : (
          // Side by side as the room allows (asked 02/10/2026).
          <Columns min={560} max={3} gap={space.md}>
            {polls.map((poll) => (
              <PollCard key={poll.Id} poll={poll} groups={groups} busy={actions.isBusy(poll.Id)}
                onEdit={() => setEditing(poll)} onToggleClosed={() => toggleClosed(poll)} onDelete={() => void remove(poll)} />
            ))}
          </Columns>
        )}
      {confirm.element}
      {notice.element}
    </View>
  );
}
