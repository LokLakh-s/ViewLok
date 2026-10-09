// The "Utilisateurs" section: JellyCrowd's "Par utilisateur" and "Groupes" sub-tabs
// (Web/admin.js:180-188, 758-1241). Members' overrides and groups live in the plugin
// configuration; a save sends only the members' fields, the groups' fields, members and
// libraries that changed (read-modify-write). "Appliquer l'accès" pushes a group's
// libraries onto its members' Jellyfin accounts (GroupsController ApplyLibraryAccess).
// "Par utilisateur" also manages the Jellyfin accounts, as jellyfin-web's dashboard (asked 10/10/2026): "Ajouter un
// utilisateur", a search, each account's page and its deletion; shown as a table or as cards (UsersViews.tsx).

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { adminErrorMessage, adminFailure } from '@/lib/jellycrowd/admin/errors';
import { formatBytes, isOverQuota } from '@/lib/jellycrowd/admin/quotas';
import { sameId } from '@/lib/jellycrowd/admin/requests';
import { applyLibraryAccess, loadConfig, virtualFolders } from '@/lib/jellycrowd/admin/settings/api';
import type { ConfigSnapshot, UserGroup } from '@/lib/jellycrowd/admin/settings/config';
import {
  accessRemoved, applyBulk, BULK_PROPS, CHILD_AGES, groupDirty, groupDraftOf, groupOps, groupsRemovingAccess, newGroupDraft, newGroupId, overrideOf, rowOf, rowOps,
  setMember, type Access, type BulkProp, type GroupDraft, type GroupErrors, type RowErrors, type TriState, type UserRow,
} from '@/lib/jellycrowd/admin/settings/users';
import type { SettingsOp } from '@/lib/jellycrowd/admin/settings/merge';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import type { UserQuotaInfoDto } from '@/lib/jellycrowd/admin/types';
import { accountsApi, filterAccounts, USERS_VIEW_KEY, type Account, type UsersView } from '@/lib/jellyfin/accounts';
import {
  nextUsersSort, readUsersSort, sortAccounts, USERS_SORT_KEYS, USERS_SORT_STORE, type UsersSort, type UsersSortKey,
} from '@/lib/jellycrowd/admin/settings/usersSort';
import { jellyfin } from '@/lib/jellyfin';
import { persistentStore } from '@/lib/storage';
import { useAsync } from '@/lib/useAsync';
import { LinkBox } from '../../LinkBox';
import { Loading, type PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Actions, Badge, Checkbox, ChoiceChips, SelectMenu, SmallButton } from '../controls';
import { useNotice } from '../Notice';
import { AdminPage, Empty, LoadError, Refusal, useMembers } from '../Shell';
import { NewAccountDialog } from '../accounts/NewAccountDialog';
import { accessChoices, UsersMosaic, UsersTable } from './UsersViews';
import { SaveBar, SettingsCard } from './Frame';
import { FieldFrame, Input, SelectBox } from './inputs';
import { useSave } from './useSave';
import { Columns } from '../../Columns';

/** "Utilisateurs": its tabs (Par utilisateur, Groupes, Enfants) are the menu's (lib/adminMenu.ts), drawn by AdminPage. */
function UsersFrame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <AdminPage title={t('admin.sections.users')} subtitle={t('settings.users.subtitle')} footer={footer}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Text style={{ color: colors.textDim, fontSize: font.small + 1 }}>{t('settings.users.elsewhere')}</Text>
        <SmallLink href={'/admin/media' as Href} text={t('settings.users.ownership')} />
      </View>
      {children}
    </AdminPage>
  );
}

function SmallLink({ href, text }: { href: Href; text: string }) {
  return (
    <LinkBox href={href} style={{ paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border }}
      hoverStyle={{ backgroundColor: colors.surfaceHigh }}>
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{text}</Text>
    </LinkBox>
  );
}

/** Loads the configuration and keeps it (a save replaces it), or says why it cannot. */
function useSnapshot() {
  const load = useAsync((signal) => loadConfig(settingsTransport, signal), []);
  const [snapshot, setSnapshot] = useState<ConfigSnapshot | null>(null);
  useEffect(() => { if (load.data) setSnapshot(load.data); }, [load.data]);
  return { snapshot, setSnapshot, error: load.error, reload: load.reload };
}

const triChoices = (): { value: TriState; label: string }[] => [
  { value: '', label: t('settings.groupsPage.notSet') },
  { value: 'yes', label: t('settings.users.yes') },
  { value: 'no', label: t('settings.users.no') },
];

function SmallLabel({ children }: { children: string }) {
  return <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{children}</Text>;
}

// ---- per user (C7)

/** The default quota, as a reader says it. */
const defaultQuotaText = (snapshot: ConfigSnapshot) =>
  snapshot.DefaultUserQuotaBytes > 0 ? formatBytes(snapshot.DefaultUserQuotaBytes) : t('settings.quotaEdit.unlimited');

/** "Au-dessus du quota (N)": only those members (kept in the address, where the dashboard's alert leads). */
function OverQuotaChip({ count, on, onChange }: { count: number; on: boolean; onChange(on: boolean): void }) {
  return (
    <Pressable role="checkbox" aria-checked={on} accessibilityLabel={t('settings.accounts.storage.overOnly', { count })} onPress={() => onChange(!on)}
      style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.sm,
        borderWidth: 1, borderColor: on ? colors.danger : `${colors.danger}88`, backgroundColor: on ? colors.danger : hovered ? `${colors.danger}1f` : 'transparent' })}>
      <Ionicons name={on ? 'checkmark' : 'alert-circle-outline'} size={16} color={on ? colors.bg : colors.danger} />
      <Text style={{ color: on ? colors.bg : colors.danger, fontSize: font.small + 1, fontWeight: '700' }}>{t('settings.accounts.storage.overOnly', { count })}</Text>
    </Pressable>
  );
}

function BulkBar({ count, onApply, onSelectAll, allSelected }: {
  count: number;
  allSelected: boolean;
  onApply(prop: BulkProp, value: string): void;
  onSelectAll(v: boolean): void;
}) {
  const [prop, setProp] = useState<BulkProp>('quota');
  const [value, setValue] = useState('');
  useEffect(() => setValue(prop === 'canRequest' || prop === 'autoApprove' ? 'yes' : ''), [prop]);
  return (
    <SettingsCard heading={t('settings.users.bulkTitle')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
        <Checkbox label={t('settings.users.selectAll')} checked={allSelected} onChange={onSelectAll} />
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('settings.users.selected', { count })}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space.md }}>
        <View style={{ gap: space.xs }}>
          <SmallLabel>{t('settings.users.bulkProp')}</SmallLabel>
          <SelectMenu label={t('settings.users.bulkProp')} value={prop} onChange={(v) => setProp(v as BulkProp)} placeholder={t('settings.choices.choose')}
            options={BULK_PROPS.map((p) => ({ value: p, label: t(`settings.users.props.${p}`) }))} />
        </View>
        <View style={{ gap: space.xs }}>
          <SmallLabel>{t('settings.users.bulkValue')}</SmallLabel>
          {prop === 'quota' || prop === 'cap'
            ? <Input label={t('settings.users.bulkValue')} value={value} onChangeText={setValue} placeholder={t('settings.users.defaultPlaceholder')} numeric width={140} />
            : prop === 'access'
              ? <ChoiceChips<Access> label={t('settings.users.bulkValue')} value={value as Access} options={accessChoices()} onChange={setValue} />
              : <ChoiceChips<string> label={t('settings.users.bulkValue')} value={value} onChange={setValue}
                options={[{ value: 'yes', label: t('settings.users.yes') }, { value: 'no', label: t('settings.users.no') }]} />}
        </View>
        <SmallButton title={t('settings.users.bulkApply')} icon="checkmark-done" onPress={() => onApply(prop, value)} />
      </View>
    </SettingsCard>
  );
}

/** The view chosen on this device ("Détails" by default). */
function useUsersView(): [UsersView, (v: UsersView) => void] {
  const [view, setView] = useState<UsersView>(() => (persistentStore.get(USERS_VIEW_KEY) === 'mosaic' ? 'mosaic' : 'details'));
  const choose = useCallback((v: UsersView) => {
    setView(v);
    persistentStore.set(USERS_VIEW_KEY, v);
  }, []);
  return [view, choose];
}

/** The order chosen on this device (by name by default). */
function useUsersSort(): [UsersSort, (s: UsersSort) => void] {
  const [sort, setSort] = useState<UsersSort>(() => readUsersSort(persistentStore.get(USERS_SORT_STORE)));
  const choose = useCallback((s: UsersSort) => {
    setSort(s);
    persistentStore.set(USERS_SORT_STORE, JSON.stringify(s));
  }, []);
  return [sort, choose];
}

/** The mosaic has no columns: the order chosen here (the table's headings do it there). */
function SortControl({ sort, onSort }: { sort: UsersSort; onSort(s: UsersSort): void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      <SmallLabel>{t('settings.accounts.sort.label')}</SmallLabel>
      <SelectMenu label={t('settings.accounts.sort.label')} value={sort.key} minWidth={170} placeholder={t('settings.choices.choose')}
        onChange={(key) => onSort(nextUsersSort({ ...sort, key: '' as UsersSortKey }, key as UsersSortKey))}
        options={USERS_SORT_KEYS.map((k) => ({ value: k, label: t(`settings.accounts.columns.${k}`) }))} />
      <SmallButton title={t(sort.dir === 'asc' ? 'settings.accounts.sort.asc' : 'settings.accounts.sort.desc')} icon={sort.dir === 'asc' ? 'arrow-up' : 'arrow-down'}
        label={t('settings.accounts.sort.flip')} onPress={() => onSort({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })} />
    </View>
  );
}

function Toolbar({ query, onQuery, view, onView, onAdd, sort, onSort, over }: {
  /** The members over their quota, and whether only they show. */
  over: { count: number; on: boolean; onChange(on: boolean): void };
  query: string;
  onQuery(q: string): void;
  view: UsersView;
  onView(v: UsersView): void;
  onAdd(): void;
  sort: UsersSort;
  onSort(s: UsersSort): void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      <SmallButton title={t('settings.accounts.add')} kind="primary" icon="person-add" onPress={onAdd} />
      <TextInput value={query} onChangeText={onQuery} accessibilityLabel={t('settings.accounts.search')} placeholder={t('settings.accounts.search')}
        placeholderTextColor={colors.textDim} autoCapitalize="none" autoCorrect={false}
        style={{ flexGrow: 1, flexBasis: 200, maxWidth: 360, minHeight: 36, color: colors.text, fontSize: font.body, backgroundColor: colors.surface,
          borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: 6 }} />
      {over.count > 0 || over.on ? <OverQuotaChip count={over.count} on={over.on} onChange={over.onChange} /> : null}
      {view === 'mosaic' ? <SortControl sort={sort} onSort={onSort} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginLeft: 'auto' }}>
        <SmallLabel>{t('settings.accounts.view.label')}</SmallLabel>
        <ChoiceChips<UsersView> label={t('settings.accounts.view.label')} value={view} onChange={onView}
          options={[{ value: 'details', label: t('settings.accounts.view.details') }, { value: 'mosaic', label: t('settings.accounts.view.mosaic') }]} />
      </View>
    </View>
  );
}

function PerUser({ snapshot, setSnapshot, reload }: { snapshot: ConfigSnapshot; setSnapshot(s: ConfigSnapshot): void; reload(): void }) {
  // The Jellyfin accounts: names, pictures, states, last activity (an administrator's GET /Users).
  const accountsLoad = useAsync((signal) => accountsApi.list(jellyfin, signal), []);
  const libraries = useAsync((signal) => virtualFolders(settingsTransport, signal).catch(() => [] as { id: string; name: string }[]), []);
  const accounts = useMemo(() => accountsLoad.data ?? [], [accountsLoad.data]);
  const members = useMemo(() => accounts.map((a) => ({ id: a.Id, name: a.Name ?? a.Id })), [accounts]);
  const nameOf = useCallback((id: string | null | undefined) => members.find((m) => sameId(m.id, id ?? ''))?.name ?? t('admin.common.unknownMember'), [members]);
  const usage = useAsync((signal) => adminApi.quotas(jellyfin, signal).catch(() => [] as UserQuotaInfoDto[]), []);
  const params = useLocalSearchParams<{ over?: string; sort?: string }>();
  const router = useRouter();
  const overOnly = params.over === '1';
  const confirm = useConfirm();
  const notice = useNotice();
  const [view, setView] = useUsersView();
  const [sort, setSort] = useUsersSort();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const initial = useMemo(() => Object.fromEntries(members.map((m) => [m.id, rowOf(overrideOf(snapshot.QuotaOverrides, m.id))])), [members, snapshot]);
  const [rows, setRows] = useState<Record<string, UserRow>>(initial);
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => setRows(initial), [initial]);
  // The former Quotas page's address (/admin/quotas) asks for the most storage first: chosen as a click would.
  useEffect(() => {
    if (params.sort !== 'usage') return;
    setSort({ key: 'usage', dir: 'desc' });
    router.setParams({ sort: undefined });
  }, [params.sort, router, setSort]);
  const names = useMemo(() => ({ member: nameOf }), [nameOf]);
  const saver = useSave(setSnapshot, reload, names);

  const plan = useMemo(() => {
    const ops: SettingsOp[] = [];
    const errors: Record<string, RowErrors> = {};
    for (const m of members) {
      const r = rows[m.id];
      if (!r || !initial[m.id]) continue;
      const res = rowOps(m.id, overrideOf(snapshot.QuotaOverrides, m.id), initial[m.id]!, r);
      ops.push(...res.ops);
      if (res.errors.quota || res.errors.cap) errors[m.id] = res.errors;
    }
    return { ops, errors };
  }, [members, rows, initial, snapshot]);

  const changedMembers = new Set(plan.ops.map((o) => (o.kind === 'override' ? o.userId : ''))).size;
  const quotaById = useMemo(() => new Map((usage.data ?? []).map((i) => [i.UserId.replace(/-/g, '').toLowerCase(), i])), [usage.data]);
  const quotaOf = useCallback((id: string) => quotaById.get(id.replace(/-/g, '').toLowerCase()), [quotaById]);
  const overCount = useMemo(() => accounts.filter((a) => { const q = quotaOf(a.Id); return q ? isOverQuota(q) : false; }).length, [accounts, quotaOf]);
  // In the order asked, by the saved settings (usersSort.ts); "Au-dessus du quota": only those.
  const shown = useMemo(() => {
    const found = filterAccounts(accounts, query).filter((a) => { const q = quotaOf(a.Id); return !overOnly || (q ? isOverQuota(q) : false); });
    return sortAccounts(found, sort, { saved: initial, used: (id) => quotaOf(id)?.UsedBytes ?? null });
  }, [accounts, query, overOnly, sort, initial, quotaOf]);

  const save = async () => {
    const cut = accessRemoved(initial, rows);
    if (cut.length) {
      const ok = await confirm.ask({
        title: t('settings.confirm.accessTitle'),
        message: t('settings.confirm.accessMessage', { count: cut.length, names: cut.map(nameOf).join(', ') }),
        confirmLabel: t('settings.confirm.accessConfirm'),
        danger: true,
      });
      if (!ok) return;
    }
    await saver.save(plan.ops);
  };

  const remove = async (a: Account) => {
    const name = a.Name ?? '';
    const ok = await confirm.ask({
      title: t('settings.accounts.removeTitle'), message: t('settings.accounts.removeMessage', { name }),
      confirmLabel: t('settings.accounts.removeConfirm'), danger: true,
    });
    if (!ok) return;
    try {
      await accountsApi.remove(jellyfin, a.Id);
      setSelected((s) => s.filter((x) => x !== a.Id));
      notice.show(t('settings.accounts.removed', { name }));
      accountsLoad.reload();
    } catch (e) {
      notice.show(adminErrorMessage(e, true), 'error');
    }
  };

  if (accountsLoad.error) return <UsersFrame><LoadError error={accountsLoad.error} onRetry={accountsLoad.reload} /></UsersFrame>;
  if (!accountsLoad.data) return <UsersFrame><Loading /></UsersFrame>;
  const viewProps = {
    accounts: shown, rows, initial, errors: plan.errors, selected, quotaOf,
    onSelect: (id: string, v: boolean) => setSelected((s) => (v ? [...s, id] : s.filter((x) => x !== id))),
    onChange: (id: string, row: UserRow) => { setRows((r) => ({ ...r, [id]: row })); saver.setMessage(null); },
    onRemove: (a: Account) => void remove(a),
    sort, onSort: (key: UsersSortKey) => setSort(nextUsersSort(sort, key)),
  };
  return (
    <UsersFrame footer={(
      <SaveBar changes={changedMembers} invalid={Object.keys(plan.errors).length > 0} busy={saver.busy} message={saver.message}
        onSave={() => void save()} onDiscard={() => { setRows(initial); saver.setMessage(null); }} />
    )}>
      <Toolbar query={query} onQuery={setQuery} view={view} onView={setView} onAdd={() => setAdding(true)} sort={sort} onSort={setSort}
        over={{ count: overCount, on: overOnly, onChange: (on) => router.setParams({ over: on ? '1' : undefined }) }} />
      <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>
        {t('settings.users.hint')} {t('settings.quotaEdit.defaultLine', { size: defaultQuotaText(snapshot) })} {t('admin.quotas.reservedHint')} {t('settings.users.accessHint')}
      </Text>
      {members.length > 0 && (
        <BulkBar count={selected.length} allSelected={selected.length === members.length}
          onSelectAll={(v) => setSelected(v ? members.map((m) => m.id) : [])}
          onApply={(prop, value) => {
            if (!selected.length) {
              saver.setMessage({ text: t('settings.users.bulkNone'), tone: 'warning' });
              return;
            }
            setRows((r) => applyBulk(r, selected, prop, value));
            saver.setMessage({ text: t('settings.users.bulkApplied', { count: selected.length }), tone: 'warning' });
          }} />
      )}
      {!members.length ? <Empty>{t('settings.users.empty')}</Empty>
        : !shown.length ? <Empty>{t('settings.accounts.noMatch')}</Empty>
          : view === 'details' ? <UsersTable {...viewProps} /> : <UsersMosaic {...viewProps} />}
      {adding && (
        <NewAccountDialog libraries={libraries.data ?? []} onClose={() => setAdding(false)}
          onCreated={(a) => { setAdding(false); notice.show(t('settings.accounts.new.created', { name: a.Name ?? '' })); accountsLoad.reload(); }} />
      )}
      {confirm.element}
      {notice.element}
    </UsersFrame>
  );
}

export function PerUserScreen() {
  const s = useSnapshot();
  if (s.error && adminFailure(s.error) === 'forbidden') return <Refusal />;
  if (s.snapshot) return <PerUser snapshot={s.snapshot} setSnapshot={s.setSnapshot} reload={s.reload} />;
  return <UsersFrame>{s.error ? <LoadError error={s.error} onRetry={s.reload} /> : <Loading />}</UsersFrame>;
}

// ---- groups (C8)

function GroupCard({ group, initial, err, members, libraries, librariesFailed, onChange, onRemove, onApply, applying, applyResult }: {
  group: GroupDraft;
  err: GroupErrors;
  initial: readonly GroupDraft[];
  members: { id: string; name: string }[];
  libraries: { id: string; name: string }[] | null;
  librariesFailed: boolean;
  onChange(g: GroupDraft): void;
  onRemove(): void;
  onApply(): void;
  applying: boolean;
  applyResult: { text: string; ok: boolean } | null;
}) {
  const title = group.name.trim() || t('settings.groupsPage.unnamed');
  const dirty = groupDirty(initial, group);
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => !sameId(x, id) && x !== id));
  return (
    <View role="group" aria-label={title}
      style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: dirty ? `${colors.gold}88` : colors.border, borderRadius: radius.md, padding: space.lg, gap: space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <View style={{ flexGrow: 1, flexBasis: 220 }}>
          <Input label={`${t('settings.groupsPage.name')} : ${title}`} placeholder={t('settings.groupsPage.name')} value={group.name} onChangeText={(v) => onChange({ ...group, name: v })} />
        </View>
        {group.isNew ? <Badge tone="accent" text={t('settings.groupsPage.newBadge')} /> : dirty ? <Badge tone="gold" text={t('settings.groupsPage.unsavedBadge')} /> : null}
        <SmallButton title={t('settings.groupsPage.remove')} kind="danger" icon="trash-outline" label={`${t('settings.groupsPage.remove')} : ${title}`} onPress={onRemove} />
      </View>

      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t('settings.groupsPage.settings')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.md }}>
        <FieldFrame compact label={t('settings.users.props.quota')} error={err.quota ? { error: err.quota } : null}>
          <Input label={`${t('settings.users.props.quota')} : ${title}`} value={group.quota} placeholder={t('settings.groupsPage.notSet')} numeric width={130}
            invalid={!!err.quota} onChangeText={(v) => onChange({ ...group, quota: v })} />
        </FieldFrame>
        <FieldFrame compact label={t('settings.users.props.cap')} error={err.cap ? { error: err.cap } : null}>
          <Input label={`${t('settings.users.props.cap')} : ${title}`} value={group.cap} placeholder={t('settings.groupsPage.notSet')} numeric width={130}
            invalid={!!err.cap} onChangeText={(v) => onChange({ ...group, cap: v })} />
        </FieldFrame>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.xl, rowGap: space.md }}>
        <View style={{ gap: space.xs }}>
          <SmallLabel>{t('settings.users.props.canRequest')}</SmallLabel>
          <ChoiceChips<TriState> label={`${t('settings.users.props.canRequest')} : ${title}`} value={group.canRequest} options={triChoices()} onChange={(v) => onChange({ ...group, canRequest: v })} />
        </View>
        <View style={{ gap: space.xs }}>
          <SmallLabel>{t('settings.users.props.autoApprove')}</SmallLabel>
          <ChoiceChips<TriState> label={`${t('settings.users.props.autoApprove')} : ${title}`} value={group.autoApprove} options={triChoices()} onChange={(v) => onChange({ ...group, autoApprove: v })} />
        </View>
        <View style={{ gap: space.xs }}>
          <SmallLabel>{t('settings.users.props.access')}</SmallLabel>
          <ChoiceChips<Access> label={`${t('settings.users.props.access')} : ${title}`} value={group.access}
            options={[{ value: '', label: t('settings.groupsPage.notSet') }, ...accessChoices().slice(1)]} onChange={(v) => onChange({ ...group, access: v })} />
        </View>
      </View>

      <View style={{ gap: space.xs }}>
        <Checkbox label={`${t('settings.groupsPage.childMode')}`} checked={group.childMode} onChange={(v) => onChange({ ...group, childMode: v })} />
        <Text style={{ color: colors.textDim, fontSize: font.small, marginLeft: 28 }}>{t('settings.groupsPage.childModeHint')}</Text>
        {group.childMode && (
          <View style={{ gap: space.xs, marginLeft: 28 }}>
            <SmallLabel>{t('settings.groupsPage.childMaxAge')}</SmallLabel>
            <ChoiceChips<string> label={`${t('settings.groupsPage.childMaxAge')} : ${title}`} value={group.childMaxAge} onChange={(v) => onChange({ ...group, childMaxAge: v })}
              options={CHILD_AGES.map((a) => ({ value: a, label: a === '0' ? t('settings.groupsPage.ages.all') : `${a}+` }))} />
          </View>
        )}
      </View>

      <View role="group" aria-label={`${t('settings.groupsPage.members')} : ${title}`} style={{ gap: space.xs }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t('settings.groupsPage.members')}</Text>
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('settings.groupsPage.membersHint')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
          {members.map((m) => (
            <Checkbox key={m.id} label={m.name} checked={group.members.some((x) => sameId(x, m.id))} onChange={(v) => onChange({ ...group, members: toggle(group.members, m.id, v) })} />
          ))}
        </View>
      </View>

      <View role="group" aria-label={`${t('settings.groupsPage.libraries')} : ${title}`} style={{ gap: space.xs }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t('settings.groupsPage.libraries')}</Text>
        {librariesFailed ? <Text style={{ color: colors.danger, fontSize: font.small }}>{t('settings.groupsPage.librariesUnavailable')}</Text>
          : !libraries ? <Loading />
            : libraries.length === 0 ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('settings.groupsPage.noLibraries')}</Text>
              : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
                  {libraries.map((l) => (
                    <Checkbox key={l.id} label={l.name} checked={group.libraryIds.some((x) => x.replace(/-/g, '').toLowerCase() === l.id.replace(/-/g, '').toLowerCase())}
                      onChange={(v) => onChange({ ...group, libraryIds: v ? [...group.libraryIds, l.id] : group.libraryIds.filter((x) => x.replace(/-/g, '').toLowerCase() !== l.id.replace(/-/g, '').toLowerCase()) })} />
                  ))}
                </View>
              )}
        <Actions>
          <SmallButton title={t('settings.groupsPage.apply')} icon="key-outline" busy={applying} label={`${t('settings.groupsPage.apply')} : ${title}`} onPress={onApply} />
        </Actions>
        {applyResult ? <Text role={applyResult.ok ? 'status' : 'alert'} style={{ color: applyResult.ok ? colors.accent : colors.danger, fontSize: font.small + 1 }}>{applyResult.text}</Text> : null}
      </View>
    </View>
  );
}

function Groups({ snapshot, setSnapshot, reload }: { snapshot: ConfigSnapshot; setSnapshot(s: ConfigSnapshot): void; reload(): void }) {
  const { members, nameOf, loaded } = useMembers();
  const libs = useAsync((signal) => virtualFolders(settingsTransport, signal), []);
  const confirm = useConfirm();
  const base = useMemo(() => (snapshot.UserGroups ?? []) as UserGroup[], [snapshot]);
  const initial = useMemo(() => base.map(groupDraftOf), [base]);
  const [drafts, setDrafts] = useState<GroupDraft[]>(initial);
  const [applying, setApplying] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { text: string; ok: boolean }>>({});
  useEffect(() => setDrafts(initial), [initial]);
  const groupName = useCallback((id: string) => {
    const g = drafts.find((d) => sameId(d.id, id)) ?? initial.find((d) => sameId(d.id, id));
    return g?.name.trim() || t('settings.groupsPage.unnamed');
  }, [drafts, initial]);
  const names = useMemo(() => ({ member: nameOf, group: groupName }), [nameOf, groupName]);
  const saver = useSave(setSnapshot, reload, names);
  const plan = useMemo(() => groupOps(base, initial, drafts), [base, initial, drafts]);

  const change = (next: GroupDraft[]) => {
    setDrafts(next);
    saver.setMessage(null);
  };

  /** Saves the groups' changes after asking about access taken away; false if not saved. */
  const saveGroups = async (): Promise<boolean> => {
    if (!plan.ops.length) return true;
    const cut = groupsRemovingAccess(initial, drafts);
    if (cut.length) {
      const ok = await confirm.ask({
        title: t('settings.confirm.accessTitle'),
        message: t('settings.confirm.accessGroupMessage', { count: cut.length, names: cut.map((g) => g.name.trim() || t('settings.groupsPage.unnamed')).join(', ') }),
        confirmLabel: t('settings.confirm.accessConfirm'),
        danger: true,
      });
      if (!ok) return false;
    }
    return (await saver.save(plan.ops)) !== null;
  };

  const remove = async (g: GroupDraft) => {
    const ok = await confirm.ask({
      title: t('settings.groupsPage.removeTitle'),
      message: t('settings.groupsPage.removeMessage', { name: g.name.trim() || t('settings.groupsPage.unnamed') }),
      confirmLabel: t('settings.groupsPage.removeConfirm'),
      danger: true,
    });
    if (ok) change(drafts.filter((d) => d.id !== g.id));
  };

  const apply = async (g: GroupDraft) => {
    // The groups are saved first: an invalid field stops it before asking anything.
    if (Object.keys(plan.errors).length) {
      saver.setMessage({ text: t('settings.save.invalid'), tone: 'error' });
      return;
    }
    const ok = await confirm.ask({
      title: t('settings.groupsPage.applyTitle'),
      message: t('settings.groupsPage.applyMessage', { name: g.name.trim() || t('settings.groupsPage.unnamed'), count: g.libraryIds.length }),
      confirmLabel: t('settings.groupsPage.applyConfirm'),
      danger: true,
    });
    if (!ok) return;
    setApplying(g.id);
    setResults((r) => { const next = { ...r }; delete next[g.id]; return next; });
    try {
      // Saved first, as JellyCrowd does: the server applies what the configuration holds.
      if (!(await saveGroups())) return;
      const r = await applyLibraryAccess(settingsTransport, g.id);
      let text = t('settings.groupsPage.applyDone', { applied: r.Applied, total: r.Total, libs: r.Libraries });
      if (r.Skipped > 0) text += ` ${t('settings.groupsPage.applySkipped', { count: r.Skipped })}`;
      setResults((x) => ({ ...x, [g.id]: { text, ok: true } }));
    } catch (e) {
      setResults((x) => ({ ...x, [g.id]: { text: adminErrorMessage(e, true), ok: false } }));
    } finally {
      setApplying(null);
    }
  };

  if (!loaded) return <UsersFrame><Loading /></UsersFrame>;
  const changes = plan.ops.length ? new Set(plan.ops.map((o) => ('groupId' in o ? o.groupId : o.kind === 'groupAdd' ? o.group.Id : ''))).size : 0;
  return (
    <UsersFrame footer={(
      <SaveBar changes={changes} invalid={Object.keys(plan.errors).length > 0} busy={saver.busy} message={saver.message}
        onSave={() => void saveGroups()} onDiscard={() => { setDrafts(initial); saver.setMessage(null); }} />
    )}>
      <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{t('settings.groupsPage.hint')}</Text>
      <View style={{ alignItems: 'flex-start' }}>
        <SmallButton title={t('settings.groupsPage.add')} icon="add" kind="primary" onPress={() => change([...drafts, newGroupDraft(newGroupId())])} />
      </View>
      {drafts.length === 0 ? <Empty>{t('settings.groupsPage.empty')}</Empty> : drafts.map((g) => (
        <GroupCard key={g.id} group={g} initial={initial} err={plan.errors[g.id] ?? {}} members={members} libraries={libs.data ?? null} librariesFailed={!!libs.error}
          onChange={(next) => {
            // One group per member: a member ticked here leaves the others.
            let list = drafts.map((d) => (d.id === g.id ? next : d));
            for (const m of next.members) if (!g.members.some((x) => sameId(x, m))) list = setMember(list, g.id, m, true);
            change(list);
          }}
          onRemove={() => void remove(g)} onApply={() => void apply(g)} applying={applying === g.id} applyResult={results[g.id] ?? null} />
      ))}
      {confirm.element}
    </UsersFrame>
  );
}

export function GroupsScreen() {
  const s = useSnapshot();
  if (s.error && adminFailure(s.error) === 'forbidden') return <Refusal />;
  if (s.snapshot) return <Groups snapshot={s.snapshot} setSnapshot={s.setSnapshot} reload={s.reload} />;
  return <UsersFrame>{s.error ? <LoadError error={s.error} onRetry={s.reload} /> : <Loading />}</UsersFrame>;
}
