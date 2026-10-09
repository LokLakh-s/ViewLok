// The members of "Utilisateurs", two ways (asked 10/10/2026): "Détails", a compact table - a row per account, a
// column per setting, edited in place - and "Mosaïque", a card per account. Both show the Jellyfin account (its
// picture, name, administrator / disabled / hidden, last activity), JellyCrowd's settings of the member (quota,
// requests per period, may request, auto-approval, access) and its storage - used, reserved, the bar, over quota (the
// Quotas page went into this "Stockage" column on 20/10/2026) -, and lead to the account's page
// (ui/admin/accounts/AccountEditor.tsx); "…" holds "Gérer le compte" and "Supprimer le compte". A click on a column of
// the table sorts by it (lib/jellycrowd/admin/settings/usersSort.ts), the mosaic follows the same order.

import { ScrollView, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { locale, t } from '@/i18n';
import { accountState, type Account } from '@/lib/jellyfin/accounts';
import { formatBytes, isOverQuota, isUnlimited, quotaSegments } from '@/lib/jellycrowd/admin/quotas';
import type { UserQuotaInfoDto } from '@/lib/jellycrowd/admin/types';
import type { Access, RowErrors, UserRow } from '@/lib/jellycrowd/admin/settings/users';
import type { UsersSort, UsersSortKey } from '@/lib/jellycrowd/admin/settings/usersSort';
import { LinkBox } from '../../LinkBox';
import type { PressState } from '../../kit';
import { Menu, MenuItem, useMenu } from '../../Menu';
import { colors, font, radius, space } from '../../theme';
import { Columns } from '../../Columns';
import { Avatar } from '../accounts/Avatar';
import { Badge, SelectMenu } from '../controls';
import { Input, SelectBox } from './inputs';

export const accessChoices = (): { value: Access; label: string }[] => [
  { value: '', label: t('settings.users.access.default') },
  { value: 'on', label: t('settings.users.access.on') },
  { value: 'off', label: t('settings.users.access.off') },
];

export interface UsersViewProps {
  accounts: Account[];
  rows: Record<string, UserRow>;
  initial: Record<string, UserRow>;
  errors: Record<string, RowErrors>;
  selected: string[];
  /** The member's storage (Quota/All); none for a member who never made a request. */
  quotaOf(id: string): UserQuotaInfoDto | undefined;
  onSelect(id: string, on: boolean): void;
  onChange(id: string, row: UserRow): void;
  onRemove(account: Account): void;
  /** The order (usersSort.ts) and a column's click. */
  sort: UsersSort;
  onSort(key: UsersSortKey): void;
}

export const accountHref = (id: string) => `/admin/users/${encodeURIComponent(id)}` as Href;

function when(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return t('settings.accounts.never');
  return d.toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function States({ account }: { account: Account }) {
  const states = accountState(account);
  if (!states.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      {states.map((s) => <Badge key={s} tone={s === 'admin' ? 'accent' : 'danger'} text={t(`settings.accounts.states.${s}`)} />)}
    </View>
  );
}

function NameLink({ account }: { account: Account }) {
  return (
    <LinkBox href={accountHref(account.Id)} label={t('settings.accounts.manageOf', { name: account.Name ?? '' })}>
      {({ hovered }) => (
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body, fontWeight: '700', textDecorationLine: hovered ? 'underline' : 'none' }}>{account.Name}</Text>
      )}
    </LinkBox>
  );
}

function RowMenu({ account, onRemove }: { account: Account; onRemove(a: Account): void }) {
  const menu = useMenu();
  const router = useRouter();
  const label = t('settings.accounts.actionsOf', { name: account.Name ?? '' });
  return (
    <View ref={menu.trigger} collapsable={false}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} aria-haspopup="menu" onPress={menu.show} hitSlop={6}
        style={({ hovered, pressed }: PressState) => ({ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
          backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
        <Ionicons name="ellipsis-horizontal" size={18} color={colors.text} />
      </Pressable>
      <Menu open={menu.open} anchor={menu.anchor} label={label} title={account.Name} onClose={menu.hide}>
        <MenuItem icon="person-circle-outline" label={t('settings.accounts.manage')} onPress={() => { menu.hide(); router.push(accountHref(account.Id)); }} />
        <MenuItem icon="trash-outline" danger label={t('settings.accounts.remove')} onPress={() => { menu.hide(); onRemove(account); }} />
      </Menu>
    </View>
  );
}

/**
 * A member's storage: the bar (used, then the reserved estimate in gold; red over the quota), the figures, a word when
 * over the quota. Unlimited: the figure alone; no request: said.
 */
function Storage({ info, name }: { info: UserQuotaInfoDto | undefined; name: string }) {
  const dim = { color: colors.textDim, fontSize: font.small } as const;
  if (!info) return <Text style={dim}>{t('settings.accounts.storage.none')}</Text>;
  const used = formatBytes(info.UsedBytes);
  const badges = (over: boolean) => (over ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      <Badge tone="danger" text={t('admin.quotas.over')} />
    </View>
  ) : null);
  if (isUnlimited(info)) {
    return (
      <View style={{ gap: 3, alignSelf: 'stretch' }}>
        <Text style={dim}>{t('settings.accounts.usageShort.unlimited', { used })}</Text>
        {badges(false)}
      </View>
    );
  }
  const over = isOverQuota(info);
  const seg = quotaSegments(info.UsedBytes, info.ReservedBytes, info.QuotaBytes);
  const reserved = formatBytes(info.ReservedBytes);
  return (
    <View style={{ gap: 3, alignSelf: 'stretch' }}>
      <View role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={seg.used}
        aria-label={t('admin.quotas.barLabel', { name, used, reserved, quota: formatBytes(info.QuotaBytes) })}
        style={{ flexDirection: 'row', height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
        <View style={{ width: `${seg.used}%`, backgroundColor: over ? colors.danger : colors.accent }} />
        {/* The reserved share, in gold: an estimate, not space taken. */}
        <View style={{ width: `${seg.reserved}%`, backgroundColor: `${colors.gold}99` }} />
      </View>
      <Text style={{ ...dim, color: over ? colors.danger : colors.textDim, fontWeight: over ? '700' : '400' }}>
        {t('settings.accounts.usageShort.quota', { used, quota: formatBytes(info.QuotaBytes) })}
      </Text>
      {info.ReservedBytes > 0 ? <Text style={{ ...dim, fontSize: font.small - 1 }}>{t('settings.accounts.storage.reserved', { size: reserved })}</Text> : null}
      {badges(over)}
    </View>
  );
}

const changedRow = (p: UsersViewProps, id: string) => JSON.stringify(p.rows[id]) !== JSON.stringify(p.initial[id]);

// ---- Détails: the table

const COLS = { select: 36, user: 210, activity: 132, usage: 190, quota: 96, cap: 104, canRequest: 80, autoApprove: 92, access: 142, actions: 48 } as const;
type Col = keyof typeof COLS;
// Stockage right after the name: what a phone shows before scrolling sideways.
const HEADINGS: Col[] = ['select', 'user', 'usage', 'activity', 'quota', 'cap', 'canRequest', 'autoApprove', 'access', 'actions'];
const cell = (col: Col, center = false): ViewStyle => ({ width: COLS[col], paddingHorizontal: space.xs, justifyContent: 'center', alignItems: center ? 'center' : 'flex-start' });
/** The columns a click sorts by (asked 19/10/2026). */
const SORTS: Partial<Record<Col, UsersSortKey>> = {
  user: 'user', activity: 'activity', usage: 'usage', quota: 'quota', cap: 'cap', canRequest: 'canRequest', autoApprove: 'autoApprove', access: 'access',
};

function Heading({ col, p }: { col: Exclude<Col, 'select'>; p: UsersViewProps }) {
  const key = SORTS[col];
  const text = t(`settings.accounts.columns.${col}`);
  const style = { color: colors.textDim, fontSize: font.small - 1, fontWeight: '700' as const, textTransform: 'uppercase' as const, letterSpacing: 0.3 };
  if (!key) return <Text numberOfLines={2} style={style}>{text}</Text>;
  const on = p.sort.key === key;
  // As the server's tables (server/DataTable.tsx): ⇵ on a column that sorts, its arrow in the accent once it does.
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('server.table.sortBy', { column: text })} onPress={() => p.onSort(key)} hitSlop={4}
      style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: hovered ? 0.8 : 1 })}>
      <Text numberOfLines={2} style={{ ...style, color: on ? colors.text : colors.textDim, flexShrink: 1 }}>{text}</Text>
      <Ionicons name={on ? (p.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'swap-vertical'} size={12} color={on ? colors.accent : colors.textDim} />
    </Pressable>
  );
}

/** Room kept under the table for the page's save bar (and a margin). */
const TABLE_BELOW = 88;

/**
 * The table, as tall as the window whatever the number of members (asked 26/10/2026), scrolled inside both ways: its
 * column headings stay on top, the columns too wide for the page scroll sideways.
 */
export function UsersTable(p: UsersViewProps) {
  const total = Object.values(COLS).reduce((a, b) => a + b, 0);
  const { height } = useWindowDimensions();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator style={{ height: Math.max(320, height - TABLE_BELOW), flexGrow: 0 }}
      contentContainerStyle={{ minWidth: '100%' }}>
      <View role="table" aria-label={t('settings.accounts.table')} style={{ minWidth: total, flexGrow: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' }}>
        <View role="row" style={{ flexDirection: 'row', paddingVertical: space.sm, backgroundColor: colors.surfaceHigh }}>
          {HEADINGS.map((col) => (
            <View key={col} role="columnheader" style={cell(col, col === 'canRequest' || col === 'autoApprove')}
              // The "…" column: named for screen readers, no room for its word on screen.
              aria-label={col === 'actions' ? t('settings.accounts.columns.actions') : undefined}
              aria-sort={SORTS[col] ? (p.sort.key === SORTS[col] ? (p.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}>
              {col === 'select' || col === 'actions' ? null : <Heading col={col} p={p} />}
            </View>
          ))}
        </View>
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator nestedScrollEnabled>
          {p.accounts.map((a, i) => {
            const row = p.rows[a.Id] ?? p.initial[a.Id];
            if (!row) return null;
            const name = a.Name ?? '';
            const err = p.errors[a.Id] ?? {};
            const change = (patch: Partial<UserRow>) => p.onChange(a.Id, { ...row, ...patch });
            return (
              <View key={a.Id} role="row" aria-label={name}
                style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border,
                  backgroundColor: changedRow(p, a.Id) ? `${colors.gold}14` : i % 2 ? `${colors.surface}` : 'transparent' }}>
                <View role="cell" style={cell('select', true)}>
                  <SelectBox label={t('settings.users.select', { name })} checked={p.selected.includes(a.Id)} onChange={(v) => p.onSelect(a.Id, v)} />
                </View>
                <View role="cell" style={{ ...cell('user'), flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: space.sm }}>
                  <Avatar account={a} size={30} />
                  <View style={{ flexShrink: 1, gap: 2 }}>
                    <NameLink account={a} />
                    <States account={a} />
                  </View>
                </View>
                <View role="cell" style={{ ...cell('usage'), paddingRight: space.md }}><Storage info={p.quotaOf(a.Id)} name={name} /></View>
                <View role="cell" style={cell('activity')}><Text style={{ color: colors.textDim, fontSize: font.small }}>{when(a.LastActivityDate)}</Text></View>
                <View role="cell" style={cell('quota')}>
                  <Input compact numeric label={`${t('settings.users.props.quota')} : ${name}`} value={row.quota} placeholder={t('settings.users.defaultPlaceholder')}
                    width={COLS.quota - 10} invalid={!!err.quota} onChangeText={(quota) => change({ quota })} />
                </View>
                <View role="cell" style={cell('cap')}>
                  <Input compact numeric label={`${t('settings.users.props.cap')} : ${name}`} value={row.cap} placeholder={t('settings.users.defaultPlaceholder')}
                    width={COLS.cap - 10} invalid={!!err.cap} onChangeText={(cap) => change({ cap })} />
                </View>
                <View role="cell" style={cell('canRequest', true)}>
                  <SelectBox label={`${t('settings.users.props.canRequest')} : ${name}`} checked={row.canRequest} onChange={(canRequest) => change({ canRequest })} />
                </View>
                <View role="cell" style={cell('autoApprove', true)}>
                  <SelectBox label={`${t('settings.users.props.autoApprove')} : ${name}`} checked={row.autoApprove} onChange={(autoApprove) => change({ autoApprove })} />
                </View>
                <View role="cell" style={cell('access')}>
                  <SelectMenu label={`${t('settings.users.props.access')} : ${name}`} value={row.access} minWidth={COLS.access - 10} placeholder={t('settings.choices.choose')}
                    onChange={(v) => change({ access: v as Access })} options={accessChoices()} />
                </View>
                <View role="cell" style={cell('actions', true)}><RowMenu account={a} onRemove={p.onRemove} /></View>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </ScrollView>
  );
}

// ---- Mosaïque: the cards

export function UsersMosaic(p: UsersViewProps) {
  return (
    <Columns min={300} max={4} gap={space.sm} role="list" label={t('settings.accounts.table')}>
      {p.accounts.map((a) => {
        const row = p.rows[a.Id] ?? p.initial[a.Id];
        if (!row) return null;
        const name = a.Name ?? '';
        const err = p.errors[a.Id] ?? {};
        const change = (patch: Partial<UserRow>) => p.onChange(a.Id, { ...row, ...patch });
        return (
          <View key={a.Id} role="listitem" aria-label={name}
            style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: changedRow(p, a.Id) ? `${colors.gold}88` : colors.border, borderRadius: radius.md,
              padding: space.md, gap: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <SelectBox label={t('settings.users.select', { name })} checked={p.selected.includes(a.Id)} onChange={(v) => p.onSelect(a.Id, v)} />
              <Avatar account={a} size={40} />
              <View style={{ flex: 1, gap: 2 }}>
                <NameLink account={a} />
                <States account={a} />
              </View>
              <RowMenu account={a} onRemove={p.onRemove} />
            </View>
            <Text style={{ color: colors.textDim, fontSize: font.small }}>{`${t('settings.accounts.columns.activity')} : ${when(a.LastActivityDate)}`}</Text>
            <View style={{ gap: 4 }}>
              <Text style={{ color: colors.textDim, fontSize: font.small - 1, fontWeight: '600' }}>{t('settings.accounts.columns.usage')}</Text>
              <Storage info={p.quotaOf(a.Id)} name={name} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <View style={{ gap: 2 }}>
                <Text style={{ color: colors.textDim, fontSize: font.small - 1, fontWeight: '600' }}>{t('settings.users.props.quota')}</Text>
                <Input compact numeric label={`${t('settings.users.props.quota')} : ${name}`} value={row.quota} placeholder={t('settings.users.defaultPlaceholder')}
                  width={110} invalid={!!err.quota} onChangeText={(quota) => change({ quota })} />
              </View>
              <View style={{ gap: 2 }}>
                <Text style={{ color: colors.textDim, fontSize: font.small - 1, fontWeight: '600' }}>{t('settings.users.props.cap')}</Text>
                <Input compact numeric label={`${t('settings.users.props.cap')} : ${name}`} value={row.cap} placeholder={t('settings.users.defaultPlaceholder')}
                  width={110} invalid={!!err.cap} onChangeText={(cap) => change({ cap })} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: space.xs }}>
              <Tick label={t('settings.users.props.canRequest')} name={name} checked={row.canRequest} onChange={(canRequest) => change({ canRequest })} />
              <Tick label={t('settings.users.props.autoApprove')} name={name} checked={row.autoApprove} onChange={(autoApprove) => change({ autoApprove })} />
            </View>
            <SelectMenu label={`${t('settings.users.props.access')} : ${name}`} value={row.access} minWidth={200} placeholder={t('settings.choices.choose')}
              onChange={(v) => change({ access: v as Access })} options={accessChoices().map((o) => ({ ...o, label: `${t('settings.users.props.access')} : ${o.label}` }))} />
          </View>
        );
      })}
    </Columns>
  );
}

function Tick({ label, name, checked, onChange }: { label: string; name: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      <SelectBox label={`${label} : ${name}`} checked={checked} onChange={onChange} />
      <Text style={{ color: colors.text, fontSize: font.small }}>{label}</Text>
    </View>
  );
}
