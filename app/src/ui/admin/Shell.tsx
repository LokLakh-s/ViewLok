// The frame of the admin area: the refusal page, a section's page (its menu: AdminMenu.tsx), and how a section
// shows a load that failed (a 403 is the refusal page itself).

// The bricks' pages join the menu as their modules load (lib/adminMenu.ts, addAdminPages).
import '@/bricks/installed';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { usePathname, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { adminErrorMessage, adminFailure } from '@/lib/jellycrowd/admin/errors';
import { membersOf, nameLookup, type Member } from '@/lib/jellycrowd/admin/users';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { jellyfin } from '@/lib/jellyfin';
import type { User } from '@/lib/jellyfin/types';
import { sessionStore } from '@/lib/auth/store';
import { Mark } from '../Brand';
import { MenuBackLink, useMenuBeside } from './AdminMenu';
import { adminTabsOf, adminPageLabel } from '@/lib/adminMenu';
import { LinkTabs } from './LinkTabs';
import { Body, Button, ErrorBox } from '../kit';
import { Columns } from '../Columns';
import { useGutter, useWide } from '../layout';
import { colors, font, radius, READABLE, space } from '../theme';

/** "Réservé aux administrateurs": a member who opens /admin, or a 403 from JellyCrowd. */
export function Refusal() {
  const router = useRouter();
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.xl }}>
      <View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', alignItems: 'center', gap: space.lg }}>
        <View style={{ opacity: 0.5 }}><Mark height={56} /></View>
        <Ionicons name="lock-closed-outline" size={32} color={colors.gold} />
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title, fontWeight: '800', textAlign: 'center' }}>{t('admin.refusal.title')}</Text>
        <Body dim center>{t('admin.refusal.body')}</Body>
        <Button icon="home-outline" title={t('admin.refusal.home')} onPress={() => router.replace('/')} />
      </View>
    </ScrollView>
  );
}

/**
 * A section's page: its title, an optional line under it (at a readable width), then its content across the
 * whole width. A `footer` (the settings' save bar) stays under the scrolling part, never over it.
 */
export function AdminPage({ title, subtitle, actions, children, footer }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const gutter = useGutter();
  const wide = useWide();
  const beside = useMenuBeside();
  // A page that is one of an entry's tabs (lib/adminMenu.ts, 20/10/2026): the entry's title, then the tabs.
  const group = adminTabsOf(usePathname());
  const page = (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: beside ? space.xl : space.md, paddingBottom: 96 }}>
      <View style={{ width: '100%', gap: space.lg }}>
        {beside ? null : <MenuBackLink />}
        <View style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'flex-start', gap: space.md }}>
          <View style={{ flex: wide ? 1 : undefined, gap: space.xs }}>
            <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.hero - 4, fontWeight: '800' }}>{group ? t(adminPageLabel(group.page)) : title}</Text>
            {subtitle ? <Text style={{ color: colors.textDim, fontSize: font.body, lineHeight: 21, maxWidth: READABLE }}>{subtitle}</Text> : null}
          </View>
          {actions}
        </View>
        {group ? (
          <LinkTabs label={t(group.label)} current={group.current} tabs={group.tabs.map((x) => ({ id: x.id, href: x.href as Href, label: t(x.label) }))} />
        ) : null}
        {children}
      </View>
    </ScrollView>
  );
  return footer ? <View style={{ flex: 1 }}>{page}{footer}</View> : page;
}

/** A failed load: the refusal page for a 403, else what happened and a way to try again. */
export function LoadError({ error, onRetry }: { error: unknown; onRetry(): void }) {
  if (adminFailure(error) === 'forbidden') return <Refusal />;
  return <ErrorBox message={adminErrorMessage(error)} onRetry={onRetry} />;
}

/** An empty list's line. */
export function Empty({ children }: { children: ReactNode }) {
  return (
    <View style={{ padding: space.lg, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border }}>
      <Body dim>{children}</Body>
    </View>
  );
}

/**
 * A long list shown a page at a time (a library can hold thousands of entries), its cards side by side as the
 * room allows (asked 02/10/2026). `resetKey` (the filters) starts it over at the first page.
 */
export function Paged<T>({ items, render, resetKey, pageSize = 100, min = 560 }: {
  items: readonly T[];
  render(item: T): ReactNode;
  resetKey: string;
  pageSize?: number;
  /** The narrowest a card may be. */
  min?: number;
}) {
  const [limit, setLimit] = useState(pageSize);
  useEffect(() => setLimit(pageSize), [resetKey, pageSize]);
  const rest = items.length - limit;
  return (
    <View style={{ gap: space.md }}>
      <Columns min={min} max={4} gap={space.md}>{items.slice(0, limit).map(render)}</Columns>
      {rest > 0 && (
        <View style={{ alignItems: 'flex-start' }}>
          <Button kind="secondary" icon="chevron-down" title={t('admin.common.showMore', { count: rest })} onPress={() => setLimit((l) => l + pageSize)} />
        </View>
      )}
    </View>
  );
}

let usersCache: { token: string; users: Promise<User[]> } | null = null;

/** Jellyfin's accounts (GET /Users), asked once per session: the names behind JellyCrowd's ids. */
function loadUsers(): Promise<User[]> {
  const token = sessionStore.token() ?? '';
  if (usersCache && usersCache.token === token) return usersCache.users;
  const users = adminApi.users(jellyfin);
  usersCache = { token, users };
  users.catch(() => { if (usersCache?.users === users) usersCache = null; });
  return users;
}

/**
 * The members, and a name for any id. Names are a comfort, not a must: until they come
 * (or if Jellyfin refuses the list), ids read as "Membre inconnu".
 */
export function useMembers(): { members: Member[]; nameOf(id: string | null | undefined): string; loaded: boolean } {
  const [users, setUsers] = useState<User[] | null>(null);
  useEffect(() => {
    let live = true;
    loadUsers().then((u) => { if (live) setUsers(u); }, () => { if (live) setUsers([]); });
    return () => { live = false; };
  }, []);
  return useMemo(() => {
    const list = users ?? [];
    return { members: membersOf(list), nameOf: nameLookup(list, t('admin.common.unknownMember')), loaded: users !== null };
  }, [users]);
}
