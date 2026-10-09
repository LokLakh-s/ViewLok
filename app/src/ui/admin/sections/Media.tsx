// "Médias" (16/10/2026, the administrator: JellyCrowd 1.9's "Appartenance" and the former "Médias" in one screen):
// every movie and show of the library with its owners - the whole show, a few episodes, a deletion asked for. A show is
// one line, its seasons unfolded on demand to act on one of them. The administrator ticks media (or every one shown),
// then, in the bar at the bottom, gives them to members (each is told), takes them away (silently: quota freed, the
// files stay unless the unowned cleanup covers the library) or deletes them everywhere, after
// a plain yes or no. An owner's × takes that one media from them alone. « Doublons » (19/10/2026,
// shown when there are some): the movies and episodes in more than one file (lib/jellycrowd/admin/duplicates.ts).
// In lines since 20/10/2026 (the audit of the panel): each title's size and when anyone last watched it (ViewLok's
// server), the biggest first by default (`?sort=title|played` otherwise), the weight of what is ticked, and one library
// at a time (`?library=`, when the server says where each title is and there are several).

import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { formatDay } from '@/lib/jellycrowd/admin/dates';
import { backendUnknown, duplicateTitle, fileFacts, fileName, filterDuplicates } from '@/lib/jellycrowd/admin/duplicates';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import {
  changeBody, effectivePicks, filesNote, filterRows, groupMedia, holdingLabel, inLibrary, isMediaSort, mediaLibraries, pickMovie, pickSeason, pickShow, picksSize,
  resultMessage, rowCounts, rowPlayed, rowSize, rowTitle, sortRows, subjectLabel, usersLabel, MEDIA_SORTS, OWNERSHIP_MODES, type MediaPick, type MediaRow, type MediaSort, type OwnershipMode,
} from '@/lib/jellycrowd/admin/ownership';
import { formatBytes } from '@/lib/jellycrowd/admin/quotas';
import { loadConfig } from '@/lib/jellycrowd/admin/settings/api';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import type { DuplicateDto, DuplicateFileDto, MediaHolderDto, OwnedMediaDto } from '@/lib/jellycrowd/admin/types';
import { JellyfinError } from '@/lib/jellyfin/client';
import { dateTime, relativeTime } from '@/lib/jellyfin/server/dashboard';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Loading, type PressState } from '../../kit';
import { useWide } from '../../layout';
import { colors, font, pill, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Badge, Card, Checkbox, ChoiceChips, Meta, SelectMenu, SmallButton, TextField } from '../controls';
import { useNotice } from '../Notice';
import { AdminPage, Empty, LoadError, useMembers } from '../Shell';
import { ListPoster, TmdbTitle } from '../TmdbTitle';

type Show = Extract<MediaRow, { kind: 'show' }>;
type MediaMode = OwnershipMode | 'duplicates';

/** "Severance - saison 1", or the title. */
export function mediaName(item: { Title: string; Season?: number | null }): string {
  return item.Season != null ? `${item.Title} - ${t('admin.media.season', { n: item.Season })}` : item.Title;
}

/** A box to tick, named by what it selects (no text of its own: the card says it). */
function TickBox({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange(checked: boolean): void }) {
  return (
    <Pressable role="checkbox" aria-checked={checked} aria-disabled={disabled} accessibilityLabel={label} disabled={disabled}
      onPress={() => onChange(!checked)} hitSlop={8}
      style={{ width: 22, height: 22, borderRadius: 5, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 2, opacity: disabled ? 0.6 : 1,
        borderColor: checked ? colors.accent : colors.textDim, backgroundColor: checked ? colors.accent : 'transparent' }}>
      {checked && <Ionicons name="checkmark" size={15} color={colors.accentText} />}
    </Pressable>
  );
}

/** An owner, how they hold it (whole show, episodes), since when; × takes the media from them. */
function OwnerChip({ owner, label, onTake }: { owner: MediaHolderDto; label: string; onTake(): void }) {
  const holding = holdingLabel(owner);
  const since = formatDay(owner.SinceUtc);
  const take = t('admin.ownership.takeOne', { media: label, user: owner.Name });
  const name = [owner.Name, holding, since ? t('admin.ownership.sinceDate', { date: since }) : '', owner.Leaving ? t('admin.ownership.leaving') : '']
    .filter(Boolean).join(', ');
  return (
    <View role="listitem" accessibilityLabel={name}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: 2, paddingLeft: space.sm, paddingRight: 2, borderRadius: pill(999),
        backgroundColor: colors.surfaceHigh, borderWidth: 1, borderStyle: owner.Leaving ? 'dashed' : 'solid', borderColor: owner.Leaving ? colors.gold : 'transparent' }}>
      <Text style={{ color: colors.text, fontSize: font.small }}>{owner.Name}{holding ? <Text style={{ color: colors.textDim }}>{` · ${holding}`}</Text> : null}</Text>
      <Pressable role="button" accessibilityLabel={take} onPress={onTake} hitSlop={6}
        style={({ hovered }: PressState) => ({ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
          backgroundColor: hovered ? `${colors.danger}44` : 'transparent' })}>
        <Ionicons name="close" size={14} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

/** The owners of a media, or "Aucun propriétaire". */
function Owners({ owners, label, onTake }: { owners: MediaHolderDto[]; label: string; onTake(owner: MediaHolderDto): void }) {
  if (owners.length === 0) return <Text style={{ color: colors.textDim, fontSize: font.small, fontStyle: 'italic' }}>{t('admin.ownership.noOwner')}</Text>;
  return (
    <View role="list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {owners.map((o) => <OwnerChip key={o.UserId || o.Name} owner={o} label={label} onTake={() => onTake(o)} />)}
    </View>
  );
}

/** The columns of a wide screen (the title and the owners share the rest). */
const COL = { tick: 30, size: 92, played: 112 } as const;

/** "il y a 3 j", or "Jamais"; the day itself for a screen reader and on hover. */
function Played({ at, now }: { at: string | null | undefined; now: number }) {
  const text = at ? relativeTime(at, now) : t('admin.media.neverPlayed');
  return (
    <Text aria-label={at ? t('admin.media.playedOn', { date: dateTime(at) }) : t('admin.media.neverPlayedLong')} {...({ title: at ? dateTime(at) : undefined } as object)}
      style={{ color: at ? colors.text : colors.textDim, fontSize: font.small }}>{text}</Text>
  );
}

/** A line's figures on a phone: its size, when it was last watched. */
function PhoneFacts({ size, at, now, plays }: { size: number; at: string | null | undefined; now: number; plays: boolean }) {
  return (
    <Text style={{ color: colors.textDim, fontSize: font.small }}>
      {formatBytes(size)}{plays ? ` · ${at ? t('admin.media.playedAgo', { when: relativeTime(at, now) }) : t('admin.media.neverPlayedLong')}` : ''}
    </Text>
  );
}

/** One line: a movie, or a show with its seasons unfolded under it on demand, each to tick on its own. */
function MediaLine({ row, wide, plays, now, isSelected, onToggle, onTake }: {
  row: MediaRow;
  wide: boolean;
  /** ViewLok's server says when media were last watched: the "Vu" column. */
  plays: boolean;
  now: number;
  isSelected(key: string): boolean;
  onToggle(pick: MediaPick, on: boolean): void;
  onTake(media: OwnedMediaDto | Show, owner: MediaHolderDto): void;
}) {
  const [open, setOpen] = useState(false);
  const show = row.kind === 'show' ? row : null;
  const title = rowTitle(row);
  const whole = isSelected(row.key);
  const pick = row.kind === 'movie' ? pickMovie(row.item) : pickShow(row);
  const owners = row.kind === 'movie' ? row.item.Owners : row.owners;
  const played = rowPlayed(row);
  const orphans = show ? show.seasons.filter((x) => x.Owners.length === 0).length : 0;
  const take = (o: MediaHolderDto) => (row.kind === 'movie' ? onTake(row.item, o) : onTake(row, o));
  const label = row.kind === 'movie' ? subjectLabel([row.item]) : subjectLabel([{ Title: title }]);
  const sub = show
    ? (show.seasons.length ? t('admin.media.showSeasonsCount', { count: show.seasons.length }) : t('admin.common.tv'))
    : t('admin.common.movie');
  const head = (
    <View style={{ gap: 2, minWidth: 0 }}>
      <TmdbTitle mediaType={row.kind === 'movie' ? row.item.MediaType : 'tv'} tmdbId={row.kind === 'movie' ? row.item.TmdbId : row.tmdbId} text={title} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{sub}</Text>
        {show && show.seasons.length > 0 ? (
          <Pressable role="button" aria-expanded={open} accessibilityLabel={open ? t('admin.media.hideSeasons') : t('admin.media.showSeasons', { count: show.seasons.length })}
            onPress={() => setOpen((v) => !v)} hitSlop={6}
            style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 2, opacity: hovered ? 0.75 : 1 })}>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
            <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '600' }}>{open ? t('admin.media.hideSeasons') : t('admin.media.detailSeasons')}</Text>
          </Pressable>
        ) : null}
        {orphans > 0 && owners.length > 0 ? <Badge tone="gold" text={t('admin.media.orphanSeasons', { count: orphans })} /> : null}
      </View>
      {!wide ? <PhoneFacts size={rowSize(row)} at={played} now={now} plays={plays} /> : null}
    </View>
  );
  return (
    <View role="group" aria-label={title} style={{ backgroundColor: whole ? `${colors.accent}14` : 'transparent' }}>
      <View style={{ flexDirection: 'row', alignItems: wide ? 'center' : 'flex-start', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md }}>
        <View style={{ width: COL.tick }}><TickBox label={t('admin.ownership.select', { title })} checked={whole} onChange={(on) => onToggle(pick, on)} /></View>
        <ListPoster path={row.kind === 'movie' ? row.item.PosterPath : row.posterPath} title={title} mediaType={row.kind === 'movie' ? row.item.MediaType : 'tv'} small
          jellyfinItemId={row.kind === 'movie' ? row.item.JellyfinItemId : row.seriesItemId ?? row.seasons[0]?.JellyfinItemId ?? ''} />
        <View style={{ flex: wide ? 2.4 : 1, gap: space.xs, minWidth: 0 }}>
          {head}
          {!wide ? <Owners owners={owners} label={label} onTake={take} /> : null}
        </View>
        {wide ? <Text style={{ width: COL.size, color: colors.text, fontSize: font.small + 1, fontWeight: '600', textAlign: 'right' }}>{formatBytes(rowSize(row))}</Text> : null}
        {wide ? <View style={{ flex: 2.6, minWidth: 0 }}><Owners owners={owners} label={label} onTake={take} /></View> : null}
        {wide && plays ? <View style={{ width: COL.played }}><Played at={played} now={now} /></View> : null}
      </View>
      {show && open ? (
        <View role="list" aria-label={t('admin.media.seasonsOf', { title })}>
          {show.seasons.map((x) => {
            const name = mediaName(x);
            return (
              <View key={x.JellyfinItemId} role="group" aria-label={name}
                style={{ flexDirection: 'row', alignItems: wide ? 'center' : 'flex-start', gap: space.md, paddingVertical: space.xs + 2, paddingHorizontal: space.md,
                  borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg }}>
                <View style={{ width: COL.tick }}>
                  <TickBox label={t('admin.ownership.select', { title: name })} checked={whole || isSelected(pickSeason(x).key)} disabled={whole}
                    onChange={(on) => onToggle(pickSeason(x), on)} />
                </View>
                <View style={{ width: 32 }} />
                <View style={{ flex: wide ? 2.4 : 1, gap: space.xs, minWidth: 0 }}>
                  <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{t('admin.media.season', { n: x.Season! })}</Text>
                  {!wide ? <PhoneFacts size={x.SizeBytes} at={x.LastPlayedAt} now={now} plays={plays} /> : null}
                  {!wide ? <Owners owners={x.Owners} label={subjectLabel([x])} onTake={(o) => onTake(x, o)} /> : null}
                </View>
                {wide ? <Text style={{ width: COL.size, color: colors.textDim, fontSize: font.small + 1, textAlign: 'right' }}>{formatBytes(x.SizeBytes)}</Text> : null}
                {wide ? <View style={{ flex: 2.6, minWidth: 0 }}><Owners owners={x.Owners} label={subjectLabel([x])} onTake={(o) => onTake(x, o)} /></View> : null}
                {wide && plays ? <View style={{ width: COL.played }}><Played at={x.LastPlayedAt} now={now} /></View> : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** The column headings of a wide screen: everything shown ticked at once, and the orders (a click). */
function Header({ sort, onSort, plays, all, onAll, count }: {
  sort: MediaSort; onSort(s: MediaSort): void; plays: boolean; all: boolean; onAll(on: boolean): void; count: number;
}) {
  const heading = (text: string, key?: MediaSort, style?: object) => {
    const base = { color: colors.textDim, fontSize: font.small - 1, fontWeight: '700' as const, textTransform: 'uppercase' as const, letterSpacing: 0.3 };
    if (!key) return <Text style={[base, style]}>{text}</Text>;
    const on = sort === key;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={t('server.table.sortBy', { column: text })} aria-pressed={on} onPress={() => onSort(key)} hitSlop={4}
        style={({ hovered }: PressState) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: hovered ? 0.8 : 1 }, style]}>
        <Text style={{ ...base, color: on ? colors.text : colors.textDim }}>{text}</Text>
        <Ionicons name={on ? (key === 'title' ? 'arrow-up' : 'arrow-down') : 'swap-vertical'} size={12} color={on ? colors.accent : colors.textDim} />
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md, backgroundColor: colors.surfaceHigh }}>
      <View style={{ width: COL.tick }}><TickBox label={t('admin.ownership.selectShown', { count })} checked={all} onChange={onAll} /></View>
      <View style={{ width: 32 }} />
      <View style={{ flex: 2.4 }}>{heading(t('admin.media.columns.title'), 'title')}</View>
      <View style={{ width: COL.size, alignItems: 'flex-end' }}>{heading(t('admin.media.columns.size'), 'size')}</View>
      <View style={{ flex: 2.6 }}>{heading(t('admin.media.columns.owners'))}</View>
      {plays ? <View style={{ width: COL.played }}>{heading(t('admin.media.columns.played'), 'played')}</View> : null}
    </View>
  );
}

/** The bar under the list while media are ticked: the members, then delete, take away, give, clear. */
function ActionBar({ count, size, members, chosen, busy, onToggleMember, onGive, onTake, onDelete, onClear }: {
  count: number;
  /** What the ticked media weigh. */
  size: number;
  members: { id: string; name: string }[];
  chosen: readonly string[];
  busy: boolean;
  onToggleMember(id: string): void;
  onGive(): void;
  onTake(): void;
  onDelete(): void;
  onClear(): void;
}) {
  const none = chosen.length === 0;
  return (
    <View role="region" aria-label={t('admin.media.actionsLabel')}
      style={{ gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.lg, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.accent }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
        <Text style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '700', marginRight: space.sm }}>{`${t('admin.ownership.selected', { count })} · ${formatBytes(size)}`}</Text>
        <Text style={{ color: colors.textDim, fontSize: font.small, marginRight: space.xs }}>{t('admin.ownership.members')}</Text>
        {members.map((m) => {
          const on = chosen.includes(m.id);
          return (
            <Pressable key={m.id} role="checkbox" aria-checked={on} accessibilityLabel={m.name} onPress={() => onToggleMember(m.id)}
              style={({ hovered }: PressState) => ({ paddingVertical: space.xs, paddingHorizontal: space.md, borderRadius: pill(999), borderWidth: 1,
                backgroundColor: on ? colors.accent : hovered ? colors.surfaceHigh : colors.bg, borderColor: on ? colors.accent : colors.border })}>
              <Text style={{ color: on ? colors.accentText : colors.text, fontSize: font.small, fontWeight: '600' }}>{m.name}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: space.sm }}>
        {none ? <Text style={{ flexGrow: 1, color: colors.textDim, fontSize: font.small + 1 }}>{t('admin.media.pickMembers')}</Text> : null}
        <SmallButton title={t('admin.ownership.clear')} icon="close" disabled={busy} onPress={onClear} />
        <SmallButton title={t('admin.media.delete')} kind="danger" icon="trash-outline" disabled={busy} onPress={onDelete} />
        <SmallButton title={t('admin.ownership.take')} kind="danger" icon="person-remove-outline" disabled={none || busy} busy={busy} onPress={onTake} />
        <SmallButton title={t('admin.ownership.give')} kind="ok" icon="person-add-outline" disabled={none || busy} busy={busy} onPress={onGive} />
      </View>
    </View>
  );
}

/** A title in more than one file: each file, who placed it; « Supprimer ce fichier » on an episode's copy. */
function DuplicateRow({ item, busy, onDelete }: { item: DuplicateDto; busy: boolean; onDelete(file: DuplicateFileDto): void }) {
  const title = duplicateTitle(item);
  return (
    <Card label={title}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        <Ionicons name={item.Type === 'Episode' ? 'tv-outline' : 'film-outline'} size={18} color={colors.textDim} style={{ marginTop: 2 }} />
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
          <Badge tone="gold" text={t('admin.media.duplicates.files', { count: item.Files.length })} />
        </View>
      </View>
      <View role="list" style={{ gap: space.sm }}>
        {item.Files.map((f) => (
          <View key={f.ItemId} role="listitem" accessibilityLabel={fileName(f.Path)}
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, gap: 2 }}>
              {/* A movie's copy is deleted by hand: its whole path, to copy. */}
              <Text selectable style={{ color: colors.text, fontSize: font.small }}>{item.Type === 'Movie' ? f.Path : fileName(f.Path)}</Text>
              <Meta>{fileFacts(f, item.Backend)}</Meta>
            </View>
            {f.Deletable ? (
              <SmallButton title={t('admin.media.duplicates.delete')} label={t('admin.media.duplicates.deleteLabel', { file: fileName(f.Path) })}
                kind="danger" icon="trash-outline" disabled={busy} onPress={() => onDelete(f)} />
            ) : null}
          </View>
        ))}
      </View>
      {item.Type === 'Movie' ? <Meta>{t('admin.media.duplicates.movieHint')}</Meta> : null}
      {backendUnknown(item) ? <Meta>{t('admin.media.duplicates.unknownBackend', { backend: item.Backend })}</Meta> : null}
    </Card>
  );
}

/** How many lines show at first, and at each "Afficher plus". */
const ROWS_PAGE = 100;

export function MediaPage() {
  const params = useLocalSearchParams<{ orphans?: string; view?: string; sort?: string; library?: string }>();
  const wide = useWide();
  const sort: MediaSort = isMediaSort(params.sort) ? params.sort : 'size';
  const setSort = (next: MediaSort) => router.setParams({ sort: next === 'size' ? undefined : next });
  const [limit, setLimit] = useState(ROWS_PAGE);
  const router = useRouter();
  const load = useAsync((signal) => adminApi.ownership(jellyfin, signal), []);
  const settings = useAsync((signal) => loadConfig(settingsTransport, signal).catch(() => null), []);
  const { members, nameOf } = useMembers();
  const [items, setItems] = useState<OwnedMediaDto[] | null>(null);
  const [query, setQuery] = useState('');
  const mode: MediaMode = params.view === 'duplicates' ? 'duplicates' : params.orphans === '1' ? 'orphans' : params.orphans === 'owned' ? 'owned' : 'all';
  const setMode = (m: MediaMode) => router.setParams({
    orphans: m === 'orphans' ? '1' : m === 'owned' ? 'owned' : undefined, view: m === 'duplicates' ? 'duplicates' : undefined,
  });
  const duplicatesLoad = useAsync((signal) => adminApi.duplicates(jellyfin, signal), []);
  const [duplicates, setDuplicates] = useState<DuplicateDto[] | null>(null);
  const [selected, setSelected] = useState<Record<string, MediaPick>>({});
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const notice = useNotice();
  useEffect(() => { if (load.data) setItems(load.data); }, [load.data]);
  useEffect(() => { if (duplicatesLoad.data) setDuplicates(duplicatesLoad.data); }, [duplicatesLoad.data]);
  const allRows = useMemo(() => groupMedia(items ?? []), [items]);
  const libraries = useMemo(() => mediaLibraries(allRows), [allRows]);
  const library = params.library && libraries.some((l) => l.id === params.library) ? params.library : null;
  // The library first: the tabs count within it.
  const rows = useMemo(() => inLibrary(allRows, library), [allRows, library]);
  const shown = useMemo(() => (mode === 'duplicates' ? [] : sortRows(filterRows(rows, query, mode), sort)), [rows, query, mode, sort]);
  useEffect(() => setLimit(ROWS_PAGE), [query, mode, sort, library]);
  // ViewLok's server says when each media was last watched; JellyCrowd does not: no "Vu" column then.
  const plays = (items ?? []).some((i) => i.LastPlayedAt !== undefined);
  const now = Date.now();
  const shownDuplicates = useMemo(() => filterDuplicates(duplicates ?? [], query), [duplicates, query]);
  // The chip only when there are some (or while it is chosen: the last one deleted leaves « Aucun doublon »).
  const modes: MediaMode[] = (duplicates?.length ?? 0) > 0 || mode === 'duplicates' ? [...OWNERSHIP_MODES, 'duplicates'] : [...OWNERSHIP_MODES];
  const counts = rowCounts(rows);
  const note = filesNote(settings.data as Record<string, unknown> | null);
  const picks = effectivePicks(Object.values(selected));
  const rowPick = (r: MediaRow) => (r.kind === 'movie' ? pickMovie(r.item) : pickShow(r));
  const allShown = shown.length > 0 && shown.every((r) => selected[r.key]);
  const selectShown = (on: boolean) => setSelected((cur) => {
    const next = { ...cur };
    for (const r of shown) {
      if (on) next[r.key] = rowPick(r);
      else delete next[r.key];
    }
    return next;
  });

  const toggle = (pick: MediaPick, on: boolean) => setSelected((s) => {
    const next = { ...s };
    if (on) next[pick.key] = pick;
    else delete next[pick.key];
    return next;
  });

  const reload = async () => {
    try {
      setItems(await adminApi.ownership(jellyfin));
    } catch {
      // the change went through; the list just stays as it was until the next load
    }
  };

  const change = async (giving: boolean, media: MediaPick['media'][], userIds: string[]) => {
    const ok = await confirm.ask({
      title: t(giving ? 'admin.ownership.giveTitle' : 'admin.ownership.takeTitle', { media: subjectLabel(media), users: usersLabel(userIds.map((id) => nameOf(id))) }),
      message: giving ? t('admin.ownership.giveMessage') : `${t('admin.ownership.takeMessage')} ${note}`,
      confirmLabel: t(giving ? 'admin.ownership.give' : 'admin.ownership.take'), danger: !giving,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const body = changeBody(media, userIds);
      const result = giving ? await adminApi.giveOwnership(jellyfin, body) : await adminApi.removeOwnership(jellyfin, body);
      setSelected({});
      setChosen([]);
      notice.show(resultMessage(result));
      await reload();
    } catch (e) {
      notice.show(adminErrorMessage(e, true), 'error');
    } finally {
      setBusy(false);
    }
  };

  // Deleting: yes or no (16/10/2026, the administrator: typing the title was too much), then one call per media; the
  // server forgets what it deleted at once, so the list read again no longer shows it.
  const remove = async (list: MediaPick[]) => {
    const media = list.map((p) => p.media);
    const size = formatBytes(list.reduce((n, p) => n + p.sizeBytes, 0));
    const owners = list.reduce((n, p) => n + p.owners, 0);
    const ok = await confirm.ask({
      title: t('admin.media.deleteTitle', { media: subjectLabel(media) }),
      message: t('admin.media.deleteBodyEverywhere', { size }),
      details: owners > 0 ? [t('admin.media.confirmOwners', { count: owners })] : undefined,
      confirmLabel: t('admin.media.yes'), cancelLabel: t('admin.media.no'), danger: true,
    });
    if (!ok) return;
    setBusy(true);
    let failed = 0;
    let lastError: unknown = null;
    for (const p of list) {
      try {
        if (!p.itemId) throw new Error('no item');
        await adminApi.deleteLibraryMedia(jellyfin, p.itemId);
      } catch (e) {
        failed++;
        lastError = e;
      }
    }
    setSelected({});
    const done = list.length - failed;
    if (failed === 0) notice.show(t('admin.media.deletedEverywhere', { count: done, media: subjectLabel(media) }));
    else notice.show(`${t('admin.media.deleteFailed', { count: failed })} ${lastError ? adminErrorMessage(lastError, true) : ''}`.trim(), 'error');
    await reload();
    setBusy(false);
  };

  // An episode's copy: yes or no, then the list read again (the gateway checks it all again first).
  const removeDuplicate = async (item: DuplicateDto, file: DuplicateFileDto) => {
    const ok = await confirm.ask({
      title: t('admin.media.duplicates.deleteTitle'),
      message: t('admin.media.duplicates.deleteBody', { file: fileName(file.Path), size: formatBytes(file.Size ?? 0) }),
      details: [duplicateTitle(item)],
      confirmLabel: t('admin.media.yes'), cancelLabel: t('admin.media.no'), danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await adminApi.deleteDuplicate(jellyfin, file.ItemId);
      notice.show(t('admin.media.duplicates.deleted'));
    } catch (e) {
      const status = e instanceof JellyfinError ? e.status : 0;
      notice.show(status === 409 ? t('admin.media.duplicates.refused') : status === 503 ? t('admin.media.duplicates.unavailable') : adminErrorMessage(e, true), 'error');
    }
    try {
      setDuplicates(await adminApi.duplicates(jellyfin));
    } catch {
      // the list stays as it was until the next load
    }
    setBusy(false);
  };

  const footer = picks.length > 0 && mode !== 'duplicates' ? (
    <ActionBar count={picks.length} size={picksSize(picks)} members={members} chosen={chosen} busy={busy}
      onToggleMember={(id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))}
      onGive={() => void change(true, picks.map((p) => p.media), chosen)} onTake={() => void change(false, picks.map((p) => p.media), chosen)}
      onDelete={() => void remove(picks)} onClear={() => setSelected({})} />
  ) : undefined;

  return (
    <AdminPage title={t('admin.sections.media')} footer={footer}>
      {!items ? (load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />) : (
        <View style={{ gap: space.lg }}>
          <Meta>{`${t('admin.media.subtitleEverywhere')} ${note}`}</Meta>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
            <View style={{ flexGrow: 1, flexBasis: 260 }}>
              <TextField label={t('admin.ownership.filter')} hideLabel placeholder={t('admin.ownership.filter')} value={query} onChangeText={setQuery} />
            </View>
            {libraries.length > 1 && mode !== 'duplicates' ? (
              <SelectMenu label={t('admin.media.libraryLabel')} value={library ?? ''} placeholder={t('admin.media.allLibraries')} minWidth={220}
                onChange={(v) => router.setParams({ library: v || undefined })}
                options={[{ value: '', label: t('admin.media.allLibraries') }, ...libraries.map((l) => ({ value: l.id, label: `${l.name} (${l.count})` }))]} />
            ) : null}
            {/* At most the row's width: four chips go to a second line on a phone instead of past the screen. */}
            <View style={{ flexShrink: 1, maxWidth: '100%' }}>
              <ChoiceChips<MediaMode> label={t('admin.ownership.modesLabel')} value={mode} onChange={setMode}
                options={modes.map((m) => ({ value: m, label: t(`admin.ownership.modes.${m}`, { count: m === 'duplicates' ? duplicates?.length ?? 0 : counts[m] }) }))} />
            </View>
          </View>
          {mode === 'duplicates' ? (
            <>
              <Meta>{t('admin.media.duplicates.intro')}</Meta>
              {!duplicates ? (duplicatesLoad.error ? <LoadError error={duplicatesLoad.error} onRetry={duplicatesLoad.reload} /> : <Loading />)
                : shownDuplicates.length === 0 ? <Empty>{query ? t('admin.common.noResults') : t('admin.media.duplicates.empty')}</Empty>
                : shownDuplicates.map((d) => <DuplicateRow key={d.ItemId} item={d} busy={busy} onDelete={(f) => void removeDuplicate(d, f)} />)}
            </>
          ) : shown.length === 0
            ? <Empty>{query || mode !== 'all' || library ? t('admin.common.noResults') : t('admin.ownership.empty')}</Empty>
            : (
              <>
                {!wide ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
                    <Checkbox label={t('admin.ownership.selectShown', { count: shown.length })} checked={allShown} onChange={selectShown} />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                      <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('admin.media.sortLabel')}</Text>
                      <SelectMenu label={t('admin.media.sortLabel')} value={sort} placeholder={t('admin.media.sortLabel')} minWidth={170}
                        onChange={(v) => setSort(v as MediaSort)} options={MEDIA_SORTS.filter((k) => plays || k !== 'played').map((k) => ({ value: k, label: t(`admin.media.sorts.${k}`) }))} />
                    </View>
                  </View>
                ) : null}
                <View role="list" aria-label={t('admin.sections.media')}
                  style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, overflow: 'hidden' }}>
                  {wide ? <Header sort={sort} onSort={setSort} plays={plays} all={allShown} onAll={selectShown} count={shown.length} /> : null}
                  {shown.slice(0, limit).map((r, i) => (
                    <View key={r.key} role="listitem" style={{ borderTopWidth: i || wide ? 1 : 0, borderTopColor: colors.border }}>
                      <MediaLine row={r} wide={wide} plays={plays} now={now} isSelected={(key) => !!selected[key]} onToggle={toggle}
                        onTake={(m, o) => void change(false, ['kind' in m ? pickShow(m).media : m], [o.UserId])} />
                    </View>
                  ))}
                </View>
                {shown.length > limit ? (
                  <View style={{ alignItems: 'flex-start' }}>
                    <SmallButton title={t('admin.common.showMore', { count: shown.length - limit })} icon="chevron-down" onPress={() => setLimit((l) => l + ROWS_PAGE)} />
                  </View>
                ) : null}
                {plays ? <Meta>{t('admin.media.playedHint')}</Meta> : null}
              </>
            )}
        </View>
      )}
      {confirm.element}
      {notice.element}
    </AdminPage>
  );
}
