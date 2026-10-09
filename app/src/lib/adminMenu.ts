// The administration's menu (asked 10/10/2026: a side menu in groups, as jellyfin-web's dashboard), regrouped on
// 20/10/2026 (the administrator's choice on the audit of the panel, ROADMAP.md theme 7): 22 entries became 15 - what
// is done every day first, then the members, the follow-up, the settings. Nothing went away: the pages out of the
// menu are tabs of an entry (Utilisateurs: Groupes, Enfants; Journaux: ViewLok, Activité de Jellyfin, Fichiers du
// serveur; Bibliothèques: Affichage, Métadonnées, NFO), drawn by the page's frame (ui/admin/Shell.tsx AdminPage), or
// merged into one (Quotas into Utilisateurs).

import type { Href } from 'expo-router';
import type { Key } from '@/i18n';
import { adminHref, ADMIN_SECTIONS, type AdminSection } from './jellycrowd/admin/routes';

type CoreServerPage = 'server' | 'general' | 'branding' | 'libraries' | 'libraryDisplay' | 'libraryMetadata' | 'libraryNfo' | 'devices' | 'activity' | 'keys' | 'serverLogs' | 'tasks'
  | 'playback' | 'playbackResume' | 'playbackStreaming' | 'playbackTrickplay' | 'networking' | 'backups' | 'plugins' | 'pluginRepositories'
  | 'torrents';
/** A core page's id, or a brick's (addAdminPages). */
export type ServerPage = CoreServerPage | (string & {});
export type AdminPageId = AdminSection | ServerPage;
export type AdminGroup = 'daily' | 'members' | 'followUp' | 'config';

const serverPages: Record<CoreServerPage, string> & Record<string, string> = {
  server: '/admin/server',
  general: '/admin/general',
  branding: '/admin/branding',
  libraries: '/admin/libraries',
  libraryDisplay: '/admin/libraries/display',
  libraryMetadata: '/admin/libraries/metadata',
  libraryNfo: '/admin/libraries/nfo',
  devices: '/admin/devices',
  activity: '/admin/activity',
  keys: '/admin/keys',
  serverLogs: '/admin/server-logs',
  tasks: '/admin/tasks',
  // jellyfin-web's last pages (21/10/2026, docs/PARITE-TABLEAU-DE-BORD.md): Lecture's four, Réseau and Sauvegardes
  // (tabs of Serveur Jellyfin), Extensions and their repositories.
  playback: '/admin/playback',
  playbackResume: '/admin/playback/resume',
  playbackStreaming: '/admin/playback/streaming',
  playbackTrickplay: '/admin/playback/trickplay',
  networking: '/admin/networking',
  backups: '/admin/backups',
  plugins: '/admin/plugins',
  pluginRepositories: '/admin/plugins/repositories',
  // ViewLok's torrents at the torrent client (29/10/2026): a tab of Demandes, so the menu keeps its entries.
  torrents: '/admin/requests/torrents',
};

/** The core's pages' addresses, then the bricks' (addAdminPages). */
export const SERVER_PAGES: Readonly<Record<CoreServerPage, string>> & Readonly<Record<string, string>> = serverPages;

const menu: { group: AdminGroup; pages: AdminPageId[] }[] = [
  { group: 'daily', pages: ['server', 'requests', 'media', 'moderation', 'polls'] },
  { group: 'members', pages: ['users', 'devices', 'stats'] },
  { group: 'followUp', pages: ['logs', 'tasks'] },
  { group: 'config', pages: ['settings', 'general', 'branding', 'libraries', 'playback', 'plugins', 'keys'] },
];

export const ADMIN_MENU: readonly { group: AdminGroup; pages: readonly AdminPageId[] }[] = menu;

/** The pages out of the menu, and the entry they belong to now (one of its tabs, or merged into it). */
const BELONGS: Record<string, AdminPageId> = {
  kids: 'users', quotas: 'users', activity: 'logs', serverLogs: 'logs', libraryDisplay: 'libraries', libraryMetadata: 'libraries', libraryNfo: 'libraries',
  playbackResume: 'playback', playbackStreaming: 'playback', playbackTrickplay: 'playback', networking: 'general', backups: 'general', pluginRepositories: 'plugins',
  torrents: 'requests',
};

export interface AdminTab { id: string; href: string; label: Key }

/** An entry's tabs, in order; its title is the entry's. */
const tabGroups: { page: AdminPageId; label: Key; tabs: AdminTab[] }[] = [
  { page: 'requests', label: 'admin.tabs.requestsLabel', tabs: [
    { id: 'requests', href: '/admin/requests', label: 'admin.tabs.requests' },
    { id: 'torrents', href: '/admin/requests/torrents', label: 'admin.sections.torrents' },
  ] },
  { page: 'users', label: 'admin.tabs.usersLabel', tabs: [
    { id: 'perUser', href: '/admin/users', label: 'settings.users.tabs.perUser' },
    { id: 'groups', href: '/admin/users/groups', label: 'settings.users.tabs.groups' },
    { id: 'kids', href: '/admin/kids', label: 'admin.tabs.kids' },
    // ViewLok's own (09/12/2026): the storage guard, the tiers, how long media are kept.
    { id: 'storage', href: '/admin/users/storage', label: 'settings.users.tabs.storage' },
  ] },
  { page: 'logs', label: 'admin.tabs.logsLabel', tabs: [
    { id: 'lokview', href: '/admin/logs', label: 'admin.tabs.lokviewLog' },
    { id: 'jellyfin', href: '/admin/activity', label: 'admin.tabs.jellyfinActivity' },
    { id: 'files', href: '/admin/server-logs', label: 'admin.tabs.serverFiles' },
  ] },
  { page: 'libraries', label: 'admin.tabs.librariesLabel', tabs: [
    { id: 'libraries', href: '/admin/libraries', label: 'admin.tabs.libraries' },
    { id: 'display', href: '/admin/libraries/display', label: 'admin.sections.libraryDisplay' },
    { id: 'metadata', href: '/admin/libraries/metadata', label: 'admin.sections.libraryMetadata' },
    { id: 'nfo', href: '/admin/libraries/nfo', label: 'admin.sections.libraryNfo' },
  ] },
  { page: 'general', label: 'admin.tabs.generalLabel', tabs: [
    { id: 'general', href: '/admin/general', label: 'admin.tabs.general' },
    { id: 'networking', href: '/admin/networking', label: 'admin.sections.networking' },
    { id: 'backups', href: '/admin/backups', label: 'admin.sections.backups' },
  ] },
  { page: 'playback', label: 'admin.tabs.playbackLabel', tabs: [
    { id: 'transcoding', href: '/admin/playback', label: 'admin.tabs.transcoding' },
    { id: 'resume', href: '/admin/playback/resume', label: 'admin.tabs.resume' },
    { id: 'streaming', href: '/admin/playback/streaming', label: 'admin.tabs.streaming' },
    { id: 'trickplay', href: '/admin/playback/trickplay', label: 'admin.tabs.trickplay' },
  ] },
  { page: 'plugins', label: 'admin.tabs.pluginsLabel', tabs: [
    { id: 'plugins', href: '/admin/plugins', label: 'admin.tabs.plugins' },
    { id: 'repositories', href: '/admin/plugins/repositories', label: 'admin.tabs.repositories' },
  ] },
];

export const ADMIN_TAB_GROUPS: readonly { page: AdminPageId; label: Key; tabs: readonly AdminTab[] }[] = tabGroups;

/** A page's label (admin.sections.<id> for the core's) and icon (an Ionicons name: the core's in ui/admin/AdminMenu.tsx). */
const brickPages = new Map<string, { label: Key; icon: string }>();

/** What a brick adds to the administration (bricks/types.ts): added once, as its module of fixed data loads. */
export interface AdminPagesOf {
  /** Its pages: their addresses, labels and icons. */
  pages: Readonly<Record<string, { href: string; label: Key; icon: string }>>;
  /** Its entry in the menu: in that group, last. */
  menu?: { group: AdminGroup; page: string };
  /** Its pages out of the menu: the entry they belong to. */
  belongs?: Readonly<Record<string, string>>;
  /** Tabs: of an entry of its own (with its label), or added to a core entry's (Demandes). */
  tabs?: ReadonlyArray<{ page: string; label?: Key; tabs: readonly AdminTab[] }>;
}

export function addAdminPages(d: AdminPagesOf): void {
  for (const [id, page] of Object.entries(d.pages)) {
    if (id in serverPages) continue;
    serverPages[id] = page.href;
    brickPages.set(id, { label: page.label, icon: page.icon });
  }
  if (d.menu) menu.find((m) => m.group === d.menu!.group)?.pages.push(d.menu.page);
  Object.assign(BELONGS, d.belongs ?? {});
  for (const group of d.tabs ?? []) {
    const known = tabGroups.find((g) => g.page === group.page);
    if (known) known.tabs.push(...group.tabs);
    else if (group.label) tabGroups.push({ page: group.page, label: group.label, tabs: [...group.tabs] });
  }
}

/** A page's label: the brick's, or admin.sections.<id>. */
export const adminPageLabel = (id: AdminPageId): Key => brickPages.get(id)?.label ?? (`admin.sections.${id}` as Key);

/** A brick's page's icon, or null: a core page (its icon in ui/admin/AdminMenu.tsx). */
export const brickPageIcon = (id: AdminPageId): string | null => brickPages.get(id)?.icon ?? null;

/** The tabs a page shows (it is one of them, exactly: a page under it, a log file or a library, shows none), or null. */
export function adminTabsOf(path: string): { page: AdminPageId; label: Key; tabs: readonly AdminTab[]; current: string } | null {
  for (const g of ADMIN_TAB_GROUPS) {
    const tab = g.tabs.find((x) => x.href === path);
    if (tab) return { page: g.page, label: g.label, tabs: g.tabs, current: tab.id };
  }
  return null;
}

const isServerPage = (id: AdminPageId): id is ServerPage => id in serverPages;

export const adminPageHref = (id: AdminPageId) => (isServerPage(id) ? serverPages[id] : adminHref(id as AdminSection)) as Href;

/** The menu's entry an address belongs to (the longest that starts it; a page out of the menu, its entry), or null outside the area. */
export function adminPageOf(path: string): AdminPageId | null {
  let best: { id: AdminPageId; length: number } | null = null;
  const pages = [...ADMIN_MENU.flatMap((m) => m.pages), ...(Object.keys(BELONGS) as AdminPageId[])];
  for (const id of new Set(pages)) {
    const href = String(adminPageHref(id));
    if ((path === href || path.startsWith(`${href}/`)) && href.length > (best?.length ?? 0)) best = { id, length: href.length };
  }
  return best ? BELONGS[best.id] ?? best.id : null;
}

/** Every page of the area (the menu's and the others', the bricks' included), for the checks that each has a place. */
export const allAdminPages = (): AdminPageId[] => [...ADMIN_SECTIONS, ...Object.keys(serverPages)];
