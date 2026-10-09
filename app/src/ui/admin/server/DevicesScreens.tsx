// Appareils → Appareils and Activité, as jellyfin-web 12.1 (src/apps/dashboard/routes/devices, routes/activity).
// The devices: renamed, deleted one by one or all at once (never the one in use: it would sign this session out). The
// activity: everyone's, the members' or the server's, filtered, sorted and paged by the server.
// Since 20/10/2026 (the audit of the panel): each device's app at a glance (its icon), tabs by app with their counts and
// a member filter, kept in the address (`?app=`, `?member=`), and « Supprimer les inactifs » (30 days; lib/jellyfin/server/devices.ts).

import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { getDeviceId } from '@/lib/device';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { jellyfin } from '@/lib/jellyfin';
import { serverApi, type ActivityQuery, type ActivitySort, type DeviceInfo } from '@/lib/jellyfin/server/api';
import { dateTime, relativeTime } from '@/lib/jellyfin/server/dashboard';
import {
  deviceCounts, deviceIcon, deviceKind, deviceMembers, filterDevices, inactiveToRemove, isDeviceFilter, isInactive, DEVICE_FILTERS, INACTIVE_DAYS,
  type DeviceFilter,
} from '@/lib/jellyfin/server/devices';
import type { ActivityEntry, LogLevel } from '@/lib/jellyfin/server/types';
import { itemHref } from '@/lib/routes';
import { useAsync } from '@/lib/useAsync';
import { Modal } from '../../jellycrowd/member/Modal';
import { LinkBox } from '../../LinkBox';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Badge, ChoiceChips, SelectMenu, SmallButton } from '../controls';
import { AdminPage, LoadError, useMembers } from '../Shell';
import { FieldFrame, Input } from '../settings/inputs';
import { Avatar } from '../accounts/Avatar';
import { CellText, DataTable, type Column } from './DataTable';
import { Note } from './ServerForm';

/** The app's icon on a tile: ViewLok's in the accent. */
function AppTile({ device }: { device: DeviceInfo }) {
  const lokview = deviceKind(device) === 'lokview';
  return (
    <View aria-hidden style={{ width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
      backgroundColor: lokview ? `${colors.accent}22` : colors.surfaceHigh }}>
      <Ionicons name={deviceIcon(device) as keyof typeof Ionicons.glyphMap} size={17} color={lokview ? colors.accent : colors.textDim} />
    </View>
  );
}

function RenameDialog({ device, onClose, onRenamed }: { device: DeviceInfo; onClose(): void; onRenamed(): void }) {
  const [name, setName] = useState(device.CustomName || device.Name || '');
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const save = async () => {
    setState({ busy: true, error: null });
    try {
      await serverApi.renameDevice(jellyfin, device.Id, name.trim());
      onRenamed();
      onClose();
    } catch (e) {
      setState({ busy: false, error: adminErrorMessage(e, true) });
    }
  };
  return (
    <Modal title={t('server.devices.renameTitle', { name: device.Name ?? '' })} onClose={onClose} closeLabel={t('admin.common.close')}>
      <FieldFrame label={t('server.devices.customName')} hint={t('server.devices.customNameHint')}>
        <Input label={t('server.devices.customName')} value={name} onChangeText={setName} autoFocus />
      </FieldFrame>
      {state.error ? <Note text={state.error} error /> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('settings.save.save')} kind="primary" icon="checkmark" busy={state.busy} onPress={() => void save()} />
      </View>
    </Modal>
  );
}

export function DevicesScreen() {
  const devices = useAsync((signal) => serverApi.devices(jellyfin, signal), []);
  const params = useLocalSearchParams<{ app?: string; member?: string }>();
  const router = useRouter();
  const filter: DeviceFilter = isDeviceFilter(params.app) ? params.app : 'all';
  const member = params.member || null;
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<DeviceInfo | null>(null);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const { element, ask } = useConfirm();
  const mine = getDeviceId();
  const now = Date.now();
  const all = useMemo(() => devices.data ?? [], [devices.data]);
  const list = useMemo(() => filterDevices(all, { filter, member, query }, now), [all, filter, member, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = deviceCounts(all, now);
  const members = useMemo(() => deviceMembers(all), [all]);
  const stale = inactiveToRemove(all, now, mine);
  // A tab with nothing in it is not offered (unless it is the one in the address).
  const tabs = DEVICE_FILTERS.filter((f) => f === 'all' || counts[f] > 0 || f === filter);
  const remove = async (d: DeviceInfo) => {
    const name = d.CustomName || d.Name || '';
    if (!(await ask({ title: t('server.devices.delete'), message: t('server.devices.deleteConfirm', { name }), confirmLabel: t('server.devices.delete'), danger: true }))) return;
    try {
      await serverApi.deleteDevice(jellyfin, d.Id);
      setNote({ text: t('server.devices.deleted', { name }), error: false });
      devices.reload();
    } catch (e) {
      setNote({ text: adminErrorMessage(e, true), error: true });
    }
  };
  const removeAll = async () => {
    const others = (devices.data ?? []).filter((d) => d.Id !== mine);
    if (!others.length) return;
    if (!(await ask({ title: t('server.devices.deleteAll'), message: t('server.devices.deleteAllConfirm', { count: others.length }), confirmLabel: t('server.devices.deleteAll'), danger: true }))) return;
    let failed = 0;
    for (const d of others) {
      try {
        await serverApi.deleteDevice(jellyfin, d.Id);
      } catch {
        failed++;
      }
    }
    setNote(failed ? { text: t('server.devices.deleteAllFailed', { count: failed }), error: true } : { text: t('server.devices.deletedAll'), error: false });
    devices.reload();
  };
  // « Supprimer les inactifs » (asked 20/10/2026): those not used for 30 days, never this one; asked first.
  const removeInactive = async () => {
    if (!stale.length) return;
    if (!(await ask({
      title: t('server.devices.deleteInactive', { count: stale.length }),
      message: t('server.devices.deleteInactiveConfirm', { count: stale.length, days: INACTIVE_DAYS }),
      details: stale.map((d) => `${d.CustomName || d.Name || ''} · ${d.AppName ?? ''} · ${d.LastUserName ?? ''} · ${relativeTime(d.DateLastActivity, now)}`),
      confirmLabel: t('server.devices.deleteInactiveButton'), danger: true,
    }))) return;
    let failed = 0;
    for (const d of stale) {
      try {
        await serverApi.deleteDevice(jellyfin, d.Id);
      } catch {
        failed++;
      }
    }
    setNote(failed ? { text: t('server.devices.deleteAllFailed', { count: failed }), error: true }
      : { text: t('server.devices.deletedInactive', { count: stale.length }), error: false });
    devices.reload();
  };
  const columns: Column<DeviceInfo>[] = [
    { id: 'active', header: t('server.devices.lastActive'), width: 150, sort: (d) => Date.parse(d.DateLastActivity ?? '') || 0,
      render: (d) => (
        <View style={{ gap: 2, alignItems: 'flex-start' }}>
          <CellText dim>{relativeTime(d.DateLastActivity, now)}</CellText>
          {isInactive(d, now) ? <Badge text={t('server.devices.inactive')} tone="gold" /> : null}
        </View>
      ) },
    { id: 'device', header: t('server.devices.device'), width: 220, grow: true, sort: (d) => d.CustomName || d.Name || '',
      render: (d) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <AppTile device={d} />
          <View style={{ gap: 2, flexShrink: 1 }}>
            <CellText>{d.CustomName || d.Name}</CellText>
            {d.CustomName && d.Name && d.CustomName !== d.Name ? <CellText dim>{d.Name}</CellText> : null}
            {d.Id === mine ? <Badge text={t('server.devices.thisDevice')} tone="accent" /> : null}
          </View>
        </View>
      ) },
    { id: 'app', header: t('server.devices.app'), width: 180, sort: (d) => d.AppName ?? '',
      render: (d) => <CellText dim>{[d.AppName, d.AppVersion].filter(Boolean).join(' ')}</CellText> },
    { id: 'user', header: t('server.devices.user'), width: 140, sort: (d) => d.LastUserName ?? '', render: (d) => <CellText dim>{d.LastUserName}</CellText> },
    { id: 'actions', header: t('server.table.actions'), headerHidden: true, width: 96, center: true,
      render: (d) => (
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          <SmallButton title="" icon="create-outline" label={t('server.devices.renameOf', { name: d.CustomName || d.Name || '' })} onPress={() => setRenaming(d)} />
          <SmallButton title="" icon="trash-outline" kind="danger" disabled={d.Id === mine}
            label={t('server.devices.deleteOf', { name: d.CustomName || d.Name || '' })} onPress={() => void remove(d)} />
        </View>
      ) },
  ];
  return (
    <AdminPage title={t('admin.sections.devices')} subtitle={t('server.devices.subtitle')}
      actions={<SmallButton title={t('server.devices.deleteAll')} icon="trash-outline" kind="danger" disabled={!devices.data?.some((d) => d.Id !== mine)} onPress={() => void removeAll()} />}>
      <ChoiceChips<DeviceFilter> label={t('server.devices.tabsLabel')} value={filter} onChange={(app) => router.setParams({ app: app === 'all' ? undefined : app })}
        options={tabs.map((f) => ({ value: f, label: t(`server.devices.tabs.${f}`, { count: counts[f], days: INACTIVE_DAYS }) }))} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, zIndex: 5 }}>
        <View style={{ flexGrow: 1, flexBasis: 240, maxWidth: 420 }}>
          <Input label={t('server.devices.search')} value={query} onChangeText={setQuery} placeholder={t('server.devices.search')} />
        </View>
        <SelectMenu label={t('server.devices.memberFilter')} value={member ?? ''} minWidth={200} placeholder={t('admin.common.allMembers')}
          onChange={(m) => router.setParams({ member: m || undefined })}
          options={[{ value: '', label: t('admin.common.allMembers') }, ...members.map((m) => ({ value: m.id, label: m.name }))]} />
        {stale.length > 0 ? (
          <SmallButton title={t('server.devices.deleteInactiveButtonCount', { count: stale.length })} icon="trash-outline" kind="danger" onPress={() => void removeInactive()} />
        ) : null}
      </View>
      {note ? <Note text={note.text} error={note.error} /> : null}
      {devices.error ? <LoadError error={devices.error} onRetry={devices.reload} />
        : !devices.data ? <Text style={{ color: colors.textDim }}>{t('common.loading')}</Text>
        : <DataTable label={t('admin.sections.devices')} columns={columns} rows={list} rowKey={(d) => d.Id} rowLabel={(d) => d.CustomName || d.Name || ''}
            initialSort={{ id: 'active', desc: true }} empty={t('server.devices.none')} />}
      {renaming && <RenameDialog device={renaming} onClose={() => setRenaming(null)} onRenamed={devices.reload} />}
      {element}
    </AdminPage>
  );
}

// ---- Activité

type View3 = 'all' | 'user' | 'system';
const PAGE = 25;
const LEVELS: LogLevel[] = ['Information', 'Warning', 'Error', 'Critical', 'Debug', 'Trace'];
const SORTS: { id: string; sort: ActivitySort }[] = [
  { id: 'date', sort: 'DateCreated' }, { id: 'user', sort: 'Username' }, { id: 'level', sort: 'LogSeverity' }, { id: 'name', sort: 'Name' }, { id: 'type', sort: 'Type' },
];

const LEVEL_TONE: Partial<Record<LogLevel, 'danger' | 'gold' | 'neutral'>> = { Error: 'danger', Critical: 'danger', Warning: 'gold' };

/** A typed day ("2026-10-10") as the start or the end of that day, or undefined. */
function dayBound(text: string, end: boolean): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), end ? 23 : 0, end ? 59 : 0, end ? 59 : 0);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function ActivityScreen() {
  const params = useLocalSearchParams<{ view?: string }>();
  const router = useRouter();
  const view: View3 = params.view === 'user' || params.view === 'system' ? params.view : 'all';
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ id: string; desc: boolean }>({ id: 'date', desc: true });
  const [filters, setFilters] = useState({ name: '', user: '', type: '', level: '', from: '', to: '' });
  const query: ActivityQuery = {
    startIndex: page * PAGE,
    limit: PAGE,
    hasUserId: view === 'all' ? undefined : view === 'user',
    name: filters.name.trim() || undefined,
    username: filters.user.trim() || undefined,
    type: filters.type.trim() || undefined,
    severity: (filters.level || undefined) as LogLevel | undefined,
    minDate: dayBound(filters.from, false),
    maxDate: dayBound(filters.to, true),
    sortBy: [SORTS.find((s) => s.id === sort.id)!.sort],
    sortOrder: [sort.desc ? 'Descending' : 'Ascending'],
  };
  const key = JSON.stringify(query);
  const entries = useAsync((signal) => serverApi.activity(jellyfin, query, signal), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = entries.data?.TotalRecordCount ?? 0;
  const items = entries.data?.Items ?? [];
  const { nameOf } = useMembers();
  const filter = (patch: Partial<typeof filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(0); };
  const sortButton = (id: string, label: string) => {
    const on = sort.id === id;
    return (
      <SmallButton key={id} title={label} icon={on ? (sort.desc ? 'arrow-down' : 'arrow-up') : 'swap-vertical'} kind={on ? 'primary' : 'secondary'}
        label={t('server.table.sortBy', { column: label })} onPress={() => { setSort(on ? { id, desc: !sort.desc } : { id, desc: id === 'date' }); setPage(0); }} />
    );
  };
  const columns: Column<ActivityEntry>[] = [
    ...(view === 'system' ? [] : [{ id: 'user', header: t('server.activity.user'), width: 150,
      render: (e: ActivityEntry) => (e.UserId && !/^0+$/.test(e.UserId.replace(/-/g, '')) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Avatar account={{ Id: e.UserId, Name: nameOf(e.UserId), PrimaryImageTag: e.UserPrimaryImageTag }} size={24} />
          <CellText>{nameOf(e.UserId)}</CellText>
        </View>
      ) : null) }]),
    { id: 'date', header: t('server.activity.date'), width: 170, render: (e) => <CellText dim>{dateTime(e.Date)}</CellText> },
    { id: 'level', header: t('server.activity.level'), width: 110,
      render: (e) => (e.Severity ? <Badge text={t(`server.levels.${e.Severity}` as Key)} tone={LEVEL_TONE[e.Severity] ?? 'neutral'} /> : null) },
    { id: 'name', header: t('server.activity.name'), width: 260, grow: true, render: (e) => <CellText>{e.Name}</CellText> },
    { id: 'overview', header: t('server.activity.overview'), width: 240, render: (e) => <CellText dim>{e.Overview || e.ShortOverview}</CellText> },
    { id: 'type', header: t('server.activity.type'), width: 160, render: (e) => <CellText dim>{e.Type}</CellText> },
    { id: 'item', header: t('server.activity.media'), headerHidden: true, width: 56, center: true,
      render: (e) => (e.ItemId ? (
        <LinkBox href={itemHref(e.ItemId)} label={t('server.activity.mediaOf', { name: e.Name ?? '' })}>
          <Ionicons name="film-outline" size={20} color={colors.accent} />
        </LinkBox>
      ) : null) },
  ];
  return (
    <AdminPage title={t('admin.sections.activity')}>
      <ChoiceChips label={t('server.activity.viewLabel')} value={view} onChange={(v) => { router.setParams({ view: v === 'all' ? undefined : v }); setPage(0); }}
        options={[{ value: 'all', label: t('server.activity.views.all') }, { value: 'user', label: t('server.activity.views.user') }, { value: 'system', label: t('server.activity.views.system') }]} />
      <View role="group" aria-label={t('server.activity.filters')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-end' }}>
        <View style={{ width: 220 }}><FieldFrame label={t('server.activity.name')} compact><Input compact label={t('server.activity.name')} value={filters.name} onChangeText={(name) => filter({ name })} /></FieldFrame></View>
        {view === 'system' ? null : (
          <View style={{ width: 160 }}><FieldFrame label={t('server.activity.user')} compact><Input compact label={t('server.activity.user')} value={filters.user} onChangeText={(user) => filter({ user })} /></FieldFrame></View>
        )}
        <View style={{ width: 160 }}><FieldFrame label={t('server.activity.type')} compact><Input compact label={t('server.activity.type')} value={filters.type} onChangeText={(type) => filter({ type })} /></FieldFrame></View>
        <FieldFrame label={t('server.activity.level')} compact>
          <SelectMenu label={t('server.activity.level')} value={filters.level} minWidth={160} placeholder={t('server.activity.anyLevel')} onChange={(level) => filter({ level })}
            options={[{ value: '', label: t('server.activity.anyLevel') }, ...LEVELS.map((l) => ({ value: l, label: t(`server.levels.${l}` as Key) }))]} />
        </FieldFrame>
        <View style={{ width: 140 }}><FieldFrame label={t('server.activity.from')} compact><Input compact label={t('server.activity.from')} value={filters.from} placeholder={t('server.activity.dayFormat')} onChangeText={(from) => filter({ from })} /></FieldFrame></View>
        <View style={{ width: 140 }}><FieldFrame label={t('server.activity.to')} compact><Input compact label={t('server.activity.to')} value={filters.to} placeholder={t('server.activity.dayFormat')} onChangeText={(to) => filter({ to })} /></FieldFrame></View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, alignItems: 'center' }}>
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('server.activity.sort')}</Text>
        {sortButton('date', t('server.activity.date'))}
        {view === 'system' ? null : sortButton('user', t('server.activity.user'))}
        {sortButton('level', t('server.activity.level'))}
        {sortButton('name', t('server.activity.name'))}
        {sortButton('type', t('server.activity.type'))}
      </View>
      {entries.error ? <LoadError error={entries.error} onRetry={entries.reload} />
        : !entries.data ? <Text style={{ color: colors.textDim }}>{t('common.loading')}</Text>
        : <DataTable label={t('admin.sections.activity')} columns={columns} rows={items} rowKey={(e) => String(e.Id)} rowLabel={(e) => e.Name ?? ''}
            empty={t('server.dashboard.noActivity')} pageSize={PAGE} />}
      {total > PAGE ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
          <SmallButton title={t('server.table.previous')} icon="chevron-back" disabled={page === 0} onPress={() => setPage((p) => p - 1)} />
          <Text role="status" style={{ color: colors.textDim, fontSize: font.small + 1 }}>
            {t('server.table.range', { from: page * PAGE + 1, to: Math.min(total, (page + 1) * PAGE), total })}
          </Text>
          <SmallButton title={t('server.table.next')} icon="chevron-forward" disabled={(page + 1) * PAGE >= total} onPress={() => setPage((p) => p + 1)} />
        </View>
      ) : null}
    </AdminPage>
  );
}
