// "Demandes": every member's requests (approve, deny, retry, retry all, edit the status
// and desired date, delete the media, remove the request, the live download state). As
// JellyCrowd's admin page (Web/admin.js renderRequests, requestRow), with the filters kept
// in the address; each request with its TMDB poster (the type's icon without one). Who owns
// what: Ownership.tsx. ViewLok's own: a torrent given for a show request (28/10/2026).

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { formatDay } from '@/lib/jellycrowd/admin/dates';
import {
  canDeleteMedia, canGiveTorrent, dayText, normalizeStatus, defaultStatusFilter, desiredDay, downloadBadge, downloadStatusOf, editChanges, editDraft, editPayload, requestActions,
  requestMembers, requestRows, requestTitle, sameId as sameMember, showsDispatchError, statusCounts, statusesById, statusLabel, withUpdated, EDIT_STATUSES,
  torrentOutcome, REQUEST_TABS, type RequestEditDraft, type RequestFilter, type RequestRow, type StatusFilter, type StatusLabel,
} from '@/lib/jellycrowd/admin/requests';
import type { AdminEditRequestDto, DownloadStatusDto, RequestRecord, RequestStatus } from '@/lib/jellycrowd/admin/types';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { ErrorText, Loading, type PressState } from '../../kit';
import { useWide } from '../../layout';
import { Menu, MenuItem, useMenu } from '../../Menu';
import { Avatar } from '../accounts/Avatar';
import { SelectBox } from '../settings/inputs';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Actions, Badge, ChoiceChips, Meta, SelectMenu, SmallButton, TextField, type Tone } from '../controls';
import { useNotice } from '../Notice';
import { AdminPage, Empty, LoadError, useMembers } from '../Shell';
import { ListPoster } from '../TmdbTitle';
import { useActions } from '../useActions';
import { RequestLink, type LinkChoice } from './RequestLink';

const STATUS_TONE: Record<StatusLabel, Tone> = { pending: 'gold', held: 'neutral', heldSpace: 'neutral', approved: 'accent', available: 'solid', denied: 'danger' };

const EDIT_LABEL: Record<RequestStatus, StatusLabel> = { Pending: 'pending', Approved: 'approved', Denied: 'denied', Available: 'available' };

/**
 * The status and desired date of one request, as JellyCrowd's row offers them (its menu and date field). « Disponible »
 * for a request that is not (ViewLok's server, `onLink`): the library's title that answers it, picked (RequestLink.tsx)
 * - by hand alone, it told no one and went back to « Approuvée » (01/11/2026).
 */
function RequestEditor({ request, busy, onSave, onLink, onCancel }: {
  request: RequestRecord;
  busy: boolean;
  onSave(body: AdminEditRequestDto): void;
  onLink?(itemId: string): void;
  onCancel(): void;
}) {
  const [draft, setDraft] = useState<RequestEditDraft>(() => editDraft(request));
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<LinkChoice | null>(null);
  const linking = !!onLink && draft.status === 'Available' && editDraft(request).status !== 'Available';
  const changed = editChanges(request, draft);
  const save = () => {
    if (linking) {
      if (!busy && picked) onLink!(picked.id);
      return;
    }
    // Enter in the date field too: nothing is sent twice, nor when nothing changed.
    if (busy || !changed) return;
    const payload = editPayload(request, draft);
    if (!payload.ok) {
      setError(t('admin.requests.editor.dayInvalid'));
      return;
    }
    setError(null);
    onSave(payload.body);
  };
  return (
    <View style={{ gap: space.md, padding: space.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.bg }}>
      <View style={{ gap: space.xs }}>
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.requests.editor.status')}</Text>
        <ChoiceChips label={t('admin.requests.editor.status')} value={draft.status}
          options={EDIT_STATUSES.map((s) => ({ value: s, label: t(`admin.requests.status.${EDIT_LABEL[s]}`) }))}
          onChange={(status: RequestStatus) => setDraft((d) => ({ ...d, status }))} />
      </View>
      {linking ? (
        <RequestLink title={request.Title} tmdbId={request.TmdbId} mediaType={String(request.MediaType)} picked={picked} onPick={setPicked} />
      ) : (
        <TextField label={t('admin.requests.editor.day')} hint={t('admin.requests.editor.dayHint')} placeholder="15/10/2026"
          value={draft.day} onChangeText={(day) => { setError(null); setDraft((d) => ({ ...d, day })); }} onSubmit={save} />
      )}
      <ErrorText>{error}</ErrorText>
      <Actions>
        <SmallButton title={t('admin.common.cancel')} onPress={onCancel} />
        {linking ? (
          <SmallButton title={t('admin.requests.link.save')} kind="primary" icon="link" busy={busy} disabled={busy || !picked} onPress={save} />
        ) : (
          <SmallButton title={t('admin.requests.editor.save')} kind="primary" icon="checkmark" busy={busy} disabled={busy || !changed} onPress={save} />
        )}
      </Actions>
    </View>
  );
}

/** What a torrent given became: sent (the editor closes, a notice says so), or why not (said under the field). */
type TorrentAnswer = { sent: true } | { sent: false; said: string | null };

/**
 * « Donner un torrent » (Requests/{id}/Torrent): its page at the indexer or its hash; the request's season of it is
 * fetched alone and handed to Sonarr. Why it was not stays under the field, to fix the link.
 */
function TorrentEditor({ busy, onSend, onCancel }: { busy: boolean; onSend(source: string): Promise<TorrentAnswer>; onCancel(): void }) {
  const [source, setSource] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const send = () => {
    if (busy || !source.trim()) return;
    setSaid(null);
    void onSend(source.trim()).then((answer) => { if (!answer.sent) setSaid(answer.said); });
  };
  return (
    <View style={{ gap: space.md, padding: space.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.bg }}>
      <TextField label={t('admin.requests.torrent.label')} hint={t('admin.requests.torrent.hint')} placeholder="https://www.yggreborn.org/torrent/…"
        value={source} onChangeText={(v) => { setSaid(null); setSource(v); }} onSubmit={send} autoFocus />
      <ErrorText>{said}</ErrorText>
      <Actions>
        <SmallButton title={t('admin.common.cancel')} onPress={onCancel} />
        <SmallButton title={t('admin.requests.torrent.send')} kind="primary" icon="magnet-outline" busy={busy} disabled={busy || !source.trim()} onPress={send} />
      </Actions>
    </View>
  );
}

/** A round button of a row (✓, ✕, ⋯): its colour says what it does; busy, a spinner. */
function RoundAction({ icon, label, onPress, tone = 'neutral', busy = false, disabled = false }: {
  icon: 'checkmark' | 'close' | 'ellipsis-horizontal'; label: string; onPress(): void; tone?: 'accent' | 'danger' | 'neutral'; busy?: boolean; disabled?: boolean;
}) {
  const color = tone === 'accent' ? colors.accent : tone === 'danger' ? colors.danger : colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} aria-busy={busy || undefined} disabled={disabled || busy} onPress={onPress} hitSlop={4}
      style={({ hovered, pressed }: PressState) => ({
        width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5,
        borderColor: tone === 'neutral' ? colors.border : `${color}88`, backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent',
        opacity: disabled ? 0.45 : 1,
      })}>
      {busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={18} color={color} />}
    </Pressable>
  );
}

/** A requester's avatars, three at most, then "+N". */
function Requesters({ ids, memberOf }: { ids: string[]; memberOf(id: string): { Id: string; Name: string; PrimaryImageTag?: string | null } }) {
  const shown = ids.slice(0, 3);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((id, i) => (
        <View key={id} style={{ marginLeft: i ? -6 : 0, borderRadius: 13, borderWidth: 2, borderColor: colors.surface }}>
          <Avatar account={memberOf(id)} size={22} />
        </View>
      ))}
      {ids.length > shown.length ? <Text style={{ marginLeft: 4, color: colors.textDim, fontSize: font.small }}>+{ids.length - shown.length}</Text> : null}
    </View>
  );
}

/** A row's state: its status, the download's progress, a dispatch failure, a deletion on its way. */
function RowState({ request, download }: { request: RequestRecord; download: DownloadStatusDto | undefined }) {
  const label = statusLabel(request);
  const badge = downloadBadge(download);
  return (
    <View style={{ gap: 4, alignItems: 'flex-start' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        <Badge text={t(`admin.requests.status.${label}`)} tone={STATUS_TONE[label]} hint={label === 'held' ? t('admin.requests.heldHint') : label === 'heldSpace' ? t('admin.requests.heldSpaceHint') : undefined} />
        {showsDispatchError(request) && <Badge tone="danger" text={`⚠ ${t('admin.requests.dispatchFailed')}`} hint={request.DispatchError} />}
        {request.DeletionRequestedAt && <Badge tone="danger" text={t('admin.requests.deletionPending')} />}
      </View>
      {badge ? (
        <View style={{ alignSelf: 'stretch', gap: 3 }}>
          <Text style={{ color: colors.accent, fontSize: font.small - 1, fontWeight: '700' }}>
            {badge.percent === null ? t(`admin.requests.download.${badge.state}`)
              : t('admin.requests.downloadPercent', { label: t(`admin.requests.download.${badge.state}`), percent: badge.percent })}
          </Text>
          {badge.percent !== null ? (
            <View aria-hidden style={{ height: 4, borderRadius: 2, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(2, Math.min(100, badge.percent))}%`, height: 4, backgroundColor: colors.accent }} />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** "⋯": what a row does besides approving and refusing. */
function RowMenu({ row, title, busy, onEdit, onRetry, onGiveTorrent, onDeleteMedia, onRemove }: {
  row: RequestRow; title: string; busy: boolean; onEdit(): void; onRetry(): void; onGiveTorrent(): void; onDeleteMedia(): void; onRemove(): void;
}) {
  const menu = useMenu();
  const label = t('admin.requests.moreOf', { title });
  return (
    <View ref={menu.trigger} collapsable={false}>
      <RoundAction icon="ellipsis-horizontal" label={label} onPress={menu.show} disabled={busy} />
      <Menu open={menu.open} anchor={menu.anchor} label={label} title={title} onClose={menu.hide}>
        <MenuItem icon="create-outline" label={t('admin.requests.edit')} onPress={() => { menu.hide(); onEdit(); }} />
        {requestActions(row.first).includes('retry') ? (
          <MenuItem icon="refresh" label={t('admin.requests.retry')} onPress={() => { menu.hide(); onRetry(); }} />
        ) : null}
        {canGiveTorrent(row.first) ? (
          <MenuItem icon="magnet-outline" label={t('admin.requests.torrent.action')} onPress={() => { menu.hide(); onGiveTorrent(); }} />
        ) : null}
        {canDeleteMedia(row.first) ? (
          <MenuItem icon="trash-outline" danger label={t('admin.requests.deleteMedia')} onPress={() => { menu.hide(); onDeleteMedia(); }} />
        ) : null}
        <MenuItem icon="remove-circle-outline" danger label={t('admin.requests.removeAll', { count: row.requests.length })}
          onPress={() => { menu.hide(); onRemove(); }} />
      </Menu>
    </View>
  );
}

/** One row: a title (its season, episode), who asked and when, where it stands, its actions. */
function RequestLine({ row, nameOf, memberOf, download, busy, selected, onSelect, onAction, onEdit, onLink, onGiveTorrent, onDeleteMedia, onRemove }: {
  row: RequestRow;
  nameOf(id: string): string;
  memberOf(id: string): { Id: string; Name: string; PrimaryImageTag?: string | null };
  download: DownloadStatusDto | undefined;
  busy: boolean;
  selected: boolean;
  onSelect(on: boolean): void;
  onAction(action: 'approve' | 'deny' | 'retry'): void;
  /** Resolves true once the server took the edit. */
  onEdit(body: AdminEditRequestDto): Promise<boolean>;
  /** « Relier à un film » (ViewLok's server); resolves true once linked. */
  onLink?(itemId: string): Promise<boolean>;
  onGiveTorrent(source: string): Promise<TorrentAnswer>;
  onDeleteMedia(): void;
  onRemove(): void;
}) {
  const wide = useWide();
  const [editing, setEditing] = useState(false);
  const [giving, setGiving] = useState(false);
  const r = row.first;
  const title = requestTitle(r);
  const ids = [...new Set(row.requests.map((x) => x.UserId))];
  const names = ids.map(nameOf).join(', ');
  const date = formatDay(r.RequestedAt);
  const desired = dayText(desiredDay(r));
  const pending = requestActions(r).includes('approve');
  const sub = [t(r.MediaType === 'tv' ? 'admin.common.tv' : r.Shelf === 'documentary' ? 'admin.common.documentary' : r.Shelf === 'standup' ? 'admin.common.standup' : r.Shelf === 'short' ? 'admin.common.short' : 'admin.common.movie'), desired ? t('admin.requests.desiredOn', { date: desired }) : null]
    .filter(Boolean).join(' · ');
  const who = (
    <View style={{ gap: 3, minWidth: 0 }}>
      <Requesters ids={ids} memberOf={memberOf} />
      <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small }}>{names}{date ? ` · ${date}` : ''}</Text>
    </View>
  );
  const quick = (
    // A fixed width on a wide screen: the columns stay aligned whether ✓ and ✕ show or not.
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, justifyContent: 'flex-end', width: wide ? 3 * 34 + 2 * space.xs : undefined }}>
      {pending ? (
        <>
          <RoundAction icon="checkmark" label={`${t('admin.requests.approve')} : ${title}`} tone="accent" busy={busy} onPress={() => onAction('approve')} />
          <RoundAction icon="close" label={`${t('admin.requests.deny')} : ${title}`} tone="danger" disabled={busy} onPress={() => onAction('deny')} />
        </>
      ) : null}
      <RowMenu row={row} title={title} busy={busy} onEdit={() => { setGiving(false); setEditing(true); }} onRetry={() => onAction('retry')}
        onGiveTorrent={() => { setEditing(false); setGiving(true); }} onDeleteMedia={onDeleteMedia} onRemove={onRemove} />
    </View>
  );
  return (
    <View role="listitem" aria-label={title}
      style={{ paddingVertical: space.sm, paddingHorizontal: space.md, gap: space.sm, backgroundColor: selected ? `${colors.accent}14` : 'transparent' }}>
      <View style={{ flexDirection: 'row', alignItems: wide ? 'center' : 'flex-start', gap: space.md }}>
        <SelectBox label={t('admin.requests.select', { title })} checked={selected} onChange={onSelect} />
        <ListPoster path={r.PosterPath} title={r.Title} jellyfinItemId={r.JellyfinItemId} mediaType={r.MediaType} small />
        <View style={{ flex: wide ? 2.2 : 1, gap: 2, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
          <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small }}>{sub}</Text>
          {showsDispatchError(r) ? <Text numberOfLines={2} style={{ color: colors.danger, fontSize: font.small }}>{r.DispatchError}</Text> : null}
          {!wide ? <View style={{ paddingTop: space.xs, gap: space.xs }}>{who}<RowState request={r} download={download} /></View> : null}
        </View>
        {wide ? <View style={{ flex: 1.2, minWidth: 0 }}>{who}</View> : null}
        {wide ? <View style={{ flex: 1.3, minWidth: 0 }}><RowState request={r} download={download} /></View> : null}
        {quick}
      </View>
      {editing ? (
        <RequestEditor request={r} busy={busy} onCancel={() => setEditing(false)}
          onSave={(body) => void onEdit(body).then((ok) => { if (ok) setEditing(false); })}
          onLink={onLink ? (itemId) => void onLink(itemId).then((ok) => { if (ok) setEditing(false); }) : undefined} />
      ) : null}
      {giving ? (
        <TorrentEditor busy={busy} onCancel={() => setGiving(false)}
          onSend={(source) => onGiveTorrent(source).then((answer) => { if (answer.sent) setGiving(false); return answer; })} />
      ) : null}
    </View>
  );
}

async function loadQueue(signal: AbortSignal): Promise<{ requests: RequestRecord[]; downloads: DownloadStatusDto[] }> {
  const [requests, downloads] = await Promise.all([
    adminApi.requests(jellyfin, signal),
    // The live queue is a bonus: without it, the requests still show.
    adminApi.downloadStatus(jellyfin, signal).catch(() => [] as DownloadStatusDto[]),
  ]);
  return { requests, downloads };
}

/** "Tout relancer" and "Actualiser", in the toolbar's "⋯". */
function ToolbarMenu({ busy, onRetryAll, onRefresh }: { busy: boolean; onRetryAll(): void; onRefresh(): void }) {
  const menu = useMenu();
  const label = t('admin.requests.toolbarMore');
  return (
    <View ref={menu.trigger} collapsable={false}>
      <RoundAction icon="ellipsis-horizontal" label={label} busy={busy} onPress={menu.show} />
      <Menu open={menu.open} anchor={menu.anchor} label={label} title={label} onClose={menu.hide}>
        <MenuItem icon="refresh-circle-outline" label={t('admin.requests.retryAll')} onPress={() => { menu.hide(); onRetryAll(); }} />
        <MenuItem icon="reload" label={t('admin.common.refresh')} onPress={() => { menu.hide(); onRefresh(); }} />
      </Menu>
    </View>
  );
}

/** How many rows show at first, and at each "Afficher plus". */
const ROWS_PAGE = 100;

/**
 * The list (decided 20/10/2026 on the audit of the panel: lines in place of cards): tabs with their counts, what
 * waits first; a search on titles and members; one row per title and state, several members' requests in one; ✓ and
 * ✕ at hand, the rest in "⋯"; rows ticked, then approved, refused or removed together. `filter.status` null: the
 * address names no tab (what waits, else all).
 */
export function RequestsList({ filter: asked, onFilter }: { filter: { status: StatusFilter | null; member: string | null }; onFilter(next: RequestFilter): void }) {
  const load = useAsync(loadQueue, []);
  const [requests, setRequests] = useState<RequestRecord[] | null>(null);
  const { nameOf, members: accounts } = useMembers();
  const notice = useNotice();
  const confirm = useConfirm();
  const actions = useActions(notice.show);
  // « Relier à un film »: ViewLok's server only (JellyCrowd has no such route).
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(ROWS_PAGE);
  // The tab when the address names none, chosen once: approving the last waiting request leaves "À traiter" empty, not on "Toutes".
  const [initial, setInitial] = useState<StatusFilter | null>(null);
  useEffect(() => {
    if (!load.data) return;
    setRequests(load.data.requests);
    setInitial((cur) => cur ?? defaultStatusFilter(load.data!.requests));
  }, [load.data]);

  const filter: RequestFilter = { status: asked.status ?? initial ?? 'pending', member: asked.member };
  const downloads = useMemo(() => statusesById(load.data?.downloads ?? []), [load.data]);
  const rows = useMemo(() => requestRows(requests ?? [], filter, query, nameOf), [requests, filter.status, filter.member, query, nameOf]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => statusCounts(requests ?? []), [requests]);
  const members = useMemo(() => requestMembers(requests ?? [], nameOf), [requests, nameOf]);
  const memberOf = (id: string) => {
    const m = accounts.find((a) => sameMember(a.id, id));
    return { Id: id, Name: m?.name ?? nameOf(id), PrimaryImageTag: m?.imageTag ?? null };
  };
  useEffect(() => { setSelected(new Set()); setLimit(ROWS_PAGE); }, [filter.status, filter.member, query]);

  const title = t('admin.sections.requests');
  if (!requests) return <AdminPage title={title}>{load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />}</AdminPage>;

  const namesOf = (row: RequestRow) => [...new Set(row.requests.map((r) => nameOf(r.UserId)))].join(', ');
  /** Each request of the row, one after the other; the list follows each answer. */
  const each = async (row: RequestRow, call: (r: RequestRecord) => Promise<RequestRecord | null | void>) => {
    for (const r of row.requests) {
      const updated = await call(r);
      if (updated) setRequests((list) => withUpdated(list ?? [], updated));
    }
  };

  const act = async (row: RequestRow, action: 'approve' | 'deny' | 'retry') => {
    const title = requestTitle(row.first);
    if (action === 'deny') {
      const ok = await confirm.ask({
        title: t('admin.requests.denyTitle'),
        message: t('admin.requests.denyMessage', { title, name: namesOf(row) }),
        confirmLabel: t('admin.requests.deny'),
        danger: true,
      });
      if (!ok) return;
    }
    const call = action === 'approve' ? adminApi.approve : action === 'deny' ? adminApi.deny : adminApi.retry;
    await actions.run(row.key, () => each(row, (r) => call(jellyfin, r.Id)),
      () => t(action === 'approve' ? 'admin.requests.approved' : action === 'deny' ? 'admin.requests.denied' : 'admin.requests.retried', { title }));
  };

  // Requests/{id}/Edit: no question asked, as on JellyCrowd's page; the row shows the result. A row of several: each.
  const edit = (row: RequestRow, body: AdminEditRequestDto) =>
    actions.run(row.key, () => each(row, (r) => adminApi.editRequest(jellyfin, r.Id, body)), () => t('admin.requests.edited', { title: requestTitle(row.first) }));

  // Requests/{id}/Link (01/11/2026): one call links the title, so every request of it; the queue read again.
  const link = (row: RequestRow, itemId: string) =>
    actions.run(row.key, () => adminApi.linkRequest(jellyfin, row.first.Id, itemId), (updated) => {
      load.reload();
      return t(normalizeStatus(updated.Status) === 'Available' ? 'admin.requests.link.done' : 'admin.requests.link.waiting', { title: requestTitle(row.first) });
    });

  // Requests/{id}/Torrent (28/10/2026): the row's show request. Sent: a notice, the queue read again; else why, under the
  // field (a failed call: the notice says it).
  const giveTorrent = async (row: RequestRow, source: string): Promise<TorrentAnswer> => {
    let answer: TorrentAnswer = { sent: false, said: null };
    await actions.run(row.key, () => adminApi.giveTorrent(jellyfin, row.first.Id, source), (result) => {
      const outcome = torrentOutcome(result);
      answer = outcome.sent ? { sent: true } : { sent: false, said: outcome.text };
      if (!outcome.sent) return null;
      load.reload();
      return outcome.text;
    });
    return answer;
  };

  // Requests/{id}/DeleteMedia erases files (after the retention period): yes or no, as JellyCrowd asks and as "Médias"
  // asks since 16/10/2026 (typing the title was too much, said the administrator). The media is the row's, once.
  const deleteMedia = async (row: RequestRow) => {
    const title = requestTitle(row.first);
    const ok = await confirm.ask({
      title: t('admin.requests.deleteMedia'),
      message: t('admin.requests.deleteMediaMessage'),
      details: [t('admin.requests.deleteMediaWhich', { title, name: namesOf(row) })],
      confirmLabel: t('admin.media.yes'),
      cancelLabel: t('admin.media.no'),
      danger: true,
    });
    if (!ok) return;
    await actions.run(row.key, () => adminApi.deleteRequestMedia(jellyfin, row.first.Id), (updated) => {
      if (updated) setRequests((list) => withUpdated(list ?? [], updated));
      return t('admin.requests.deleteMediaDone', { title });
    });
  };

  /** Requests/{id}/Delete: the records only, each of the row. JellyCrowd does not ask; ViewLok does. */
  const removeRows = async (chosen: RequestRow[]) => {
    const ok = await confirm.ask({
      title: t('admin.requests.remove'),
      message: chosen.length === 1
        ? t('admin.requests.removeMessage', { title: requestTitle(chosen[0]!.first), name: namesOf(chosen[0]!) })
        : t('admin.requests.removeMany', { count: chosen.length }),
      confirmLabel: t('admin.requests.remove'),
      danger: true,
    });
    if (!ok) return;
    for (const row of chosen) {
      await actions.run(row.key, async () => {
        for (const r of row.requests) await adminApi.deleteRequest(jellyfin, r.Id);
      }, () => {
        const gone = new Set(row.requests.map((r) => r.Id));
        setRequests((list) => (list ?? []).filter((r) => !gone.has(r.Id)));
        return chosen.length === 1 ? t('admin.requests.removed', { title: requestTitle(row.first) }) : null;
      });
    }
    if (chosen.length > 1) notice.show(t('admin.requests.removedMany', { count: chosen.length }));
    setSelected(new Set());
  };

  /** The ticked rows approved or refused (those that wait only), one after the other. */
  const decideRows = async (chosen: RequestRow[], action: 'approve' | 'deny') => {
    const waiting = chosen.filter((row) => requestActions(row.first).includes('approve'));
    if (!waiting.length) return;
    if (action === 'deny') {
      const ok = await confirm.ask({
        title: t('admin.requests.denyTitle'),
        message: t('admin.requests.denyMany', { count: waiting.length }),
        confirmLabel: t('admin.requests.deny'),
        danger: true,
      });
      if (!ok) return;
    }
    const call = action === 'approve' ? adminApi.approve : adminApi.deny;
    for (const row of waiting) await actions.run(row.key, () => each(row, (r) => call(jellyfin, r.Id)), () => null);
    notice.show(t(action === 'approve' ? 'admin.requests.approvedMany' : 'admin.requests.deniedMany', { count: waiting.length }));
    setSelected(new Set());
  };

  const retryAll = async () => {
    const ok = await confirm.ask({
      title: t('admin.requests.retryAllTitle'),
      message: t('admin.requests.retryAllMessage'),
      confirmLabel: t('admin.requests.retryAll'),
      danger: true,
    });
    if (!ok) return;
    await actions.run('retry-all', () => adminApi.retryAll(jellyfin), (result) => {
      load.reload();
      return t('admin.requests.retryAllDone', { retried: result?.Retried ?? 0, total: result?.Total ?? 0 });
    });
  };

  const shownRows = rows.slice(0, limit);
  const chosen = rows.filter((row) => selected.has(row.key));
  const chosenWaiting = chosen.filter((row) => requestActions(row.first).includes('approve')).length;
  // Under the scrolling list, as "Médias" does: at hand however far down the ticks are.
  const footer = chosen.length > 0 ? (
    <View role="region" aria-label={t('admin.requests.selection')}
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.lg,
        backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.accent }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <RoundAction icon="close" label={t('admin.requests.unselect')} onPress={() => setSelected(new Set())} />
        <Text style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '700' }}>{t('admin.requests.selected', { count: chosen.length })}</Text>
      </View>
      <View style={{ flexGrow: 1, flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm }}>
        {chosenWaiting > 0 ? (
          <SmallButton kind="ok" icon="checkmark" title={t('admin.requests.approveMany', { count: chosenWaiting })} onPress={() => void decideRows(chosen, 'approve')} />
        ) : null}
        {chosenWaiting > 0 ? (
          <SmallButton kind="danger" icon="close" title={t('admin.requests.denyManyButton')} onPress={() => void decideRows(chosen, 'deny')} />
        ) : null}
        <SmallButton kind="danger" icon="remove-circle-outline" title={t('admin.requests.removeManyButton')} onPress={() => void removeRows(chosen)} />
      </View>
    </View>
  ) : null;
  return (
    <AdminPage title={title} footer={footer}>
      <View style={{ gap: space.lg }}>
        <View style={{ gap: space.md }}>
          <ChoiceChips label={t('admin.requests.filterStatus')} value={filter.status}
            options={REQUEST_TABS.map((s) => ({ value: s, label: s === 'all' ? t('admin.requests.tabs.all') : `${t(`admin.requests.tabs.${s}`)} ${counts[s]}` }))}
            onChange={(status: StatusFilter) => onFilter({ ...filter, status })} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, zIndex: 5 }}>
            <View style={{ flexGrow: 1, flexBasis: 220, maxWidth: 420 }}>
              <TextField label={t('admin.requests.search')} hideLabel placeholder={t('admin.requests.search')} value={query} onChangeText={setQuery} />
            </View>
            <SelectMenu label={t('admin.requests.filterMember')} placeholder={t('admin.common.allMembers')} value={filter.member ?? ''}
              options={[{ value: '', label: t('admin.common.allMembers') }, ...members.map((m) => ({ value: m.id, label: m.name }))]}
              onChange={(member) => onFilter({ ...filter, member: member || null })} minWidth={200} />
            <ToolbarMenu busy={actions.isBusy('retry-all')} onRetryAll={() => void retryAll()} onRefresh={load.reload} />
            <Meta>{t('admin.requests.count', { count: rows.reduce((n, row) => n + row.requests.length, 0) })}</Meta>
          </View>
        </View>
        {rows.length === 0 ? (
          <Empty>{query.trim() ? t('admin.requests.noMatch') : filter.status === 'pending' ? t('admin.requests.nothingWaiting') : requests.length ? t('admin.requests.emptyFiltered') : t('admin.requests.empty')}</Empty>
        ) : (
          <View role="list" aria-label={t('admin.sections.requests')}
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, overflow: 'hidden' }}>
            {shownRows.map((row, i) => (
              <View key={row.key} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                <RequestLine row={row} nameOf={nameOf} memberOf={memberOf} download={downloadStatusOf(downloads, row.first)} busy={actions.isBusy(row.key)}
                  selected={selected.has(row.key)}
                  onSelect={(on) => setSelected((cur) => { const next = new Set(cur); if (on) next.add(row.key); else next.delete(row.key); return next; })}
                  onAction={(a) => void act(row, a)} onEdit={(body) => edit(row, body)} onLink={(itemId) => link(row, itemId)} onGiveTorrent={(source) => giveTorrent(row, source)}
                  onDeleteMedia={() => void deleteMedia(row)}
                  onRemove={() => void removeRows([row])} />
              </View>
            ))}
          </View>
        )}
        {rows.length > limit ? (
          <View style={{ alignItems: 'flex-start' }}>
            <SmallButton title={t('admin.common.showMore', { count: rows.length - limit })} icon="chevron-down" onPress={() => setLimit((l) => l + ROWS_PAGE)} />
          </View>
        ) : null}
        {confirm.element}
        {notice.element}
      </View>
    </AdminPage>
  );
}
