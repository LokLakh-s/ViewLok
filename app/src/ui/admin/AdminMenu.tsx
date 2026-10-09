// The administration's menu (lib/adminMenu.ts): beside the page when there is room, as jellyfin-web's dashboard;
// on a phone, the administration's first page (/admin), each page linking back to it.

// The bricks' pages join the menu as their modules load (lib/adminMenu.ts, addAdminPages).
import '@/bricks/installed';
import { createContext, useContext } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { ADMIN_MENU, adminPageHref, adminPageLabel, adminPageOf, brickPageIcon, type AdminPageId } from '@/lib/adminMenu';
import type { IconName } from '../kit';
import { LinkBox } from '../LinkBox';
import { useGutter } from '../layout';
import { colors, font, radius, space } from '../theme';

/** The menu's width beside the page, and the room the page needs for it to be there. */
export const MENU_WIDTH = 236;
export const MENU_BESIDE_FROM = 980;

/** Whether the menu is beside the page (else the page links back to it). */
export const MenuBesideContext = createContext(false);
export const useMenuBeside = () => useContext(MenuBesideContext);

/** The core's pages' icons; a brick's page has its own (lib/adminMenu.ts, brickPageIcon). */
const ICONS: Record<string, IconName> = {
  requests: 'list-outline',
  moderation: 'shield-checkmark-outline',
  polls: 'stats-chart-outline',
  quotas: 'pie-chart-outline',
  stats: 'analytics-outline',
  media: 'folder-open-outline',
  users: 'people-outline',
  kids: 'happy-outline',
  logs: 'document-text-outline',
  settings: 'settings-outline',
  server: 'speedometer-outline',
  general: 'options-outline',
  branding: 'color-palette-outline',
  libraries: 'library-outline',
  libraryDisplay: 'eye-outline',
  libraryMetadata: 'pricetags-outline',
  libraryNfo: 'document-attach-outline',
  devices: 'phone-portrait-outline',
  activity: 'pulse-outline',
  keys: 'key-outline',
  serverLogs: 'reader-outline',
  tasks: 'timer-outline',
  playback: 'play-circle-outline',
  playbackResume: 'play-skip-forward-outline',
  playbackStreaming: 'cellular-outline',
  playbackTrickplay: 'images-outline',
  networking: 'globe-outline',
  backups: 'archive-outline',
  plugins: 'extension-puzzle-outline',
  pluginRepositories: 'git-branch-outline',
  torrents: 'download-outline',
  audiobookRequests: 'headset-outline',
};

function Entries({ large }: { large: boolean }) {
  const active = adminPageOf(usePathname());
  return (
    <View role="navigation" aria-label={t('admin.sectionsLabel')} style={{ gap: large ? space.lg : space.md }}>
      {ADMIN_MENU.map(({ group, pages }) => (
        <View key={group} style={{ gap: 2 }}>
          <Text aria-hidden style={{ color: colors.textDim, fontSize: font.small, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase',
            paddingHorizontal: space.md, paddingBottom: space.xs }}>
            {t(`admin.groups.${group}`)}
          </Text>
          <View role="list" aria-label={t(`admin.groups.${group}`)} style={{ gap: 2 }}>
            {pages.map((id) => {
              const on = id === active;
              return (
                <View key={id} role="listitem">
                  <LinkBox href={adminPageHref(id)} current={on} label={t(adminPageLabel(id))}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: large ? space.md : space.sm, paddingHorizontal: space.md,
                      borderRadius: radius.sm, backgroundColor: on ? colors.surfaceHigh : 'transparent', borderLeftWidth: 3, borderLeftColor: on ? colors.accent : 'transparent' }}
                    hoverStyle={on ? null : { backgroundColor: colors.surface }}>
                    <Ionicons name={(brickPageIcon(id) as IconName | null) ?? ICONS[id] ?? 'ellipse-outline'} size={large ? 20 : 17} color={on ? colors.accent : colors.textDim} />
                    <Text numberOfLines={1} style={{ flex: 1, color: on ? colors.text : colors.textDim, fontSize: large ? font.body : font.small + 1, fontWeight: on ? '700' : '500' }}>
                      {t(adminPageLabel(id))}
                    </Text>
                    {large ? <Ionicons name="chevron-forward" size={16} color={colors.textDim} /> : null}
                  </LinkBox>
                </View>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Beside the page. */
export function AdminMenu() {
  return (
    <View style={{ width: MENU_WIDTH, borderRightWidth: 1, borderRightColor: colors.border, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingVertical: space.lg, paddingHorizontal: space.sm }}>
        <Entries large={false} />
      </ScrollView>
    </View>
  );
}

/** A phone's /admin: the menu as a page. */
export function AdminMenuPage() {
  const gutter = useGutter();
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.lg, paddingBottom: 96 }}>
      <Entries large />
    </ScrollView>
  );
}

/** Above a page on a phone: back to the menu. */
export function MenuBackLink() {
  return (
    <LinkBox href="/admin" label={t('admin.backToMenu')} dismissTo
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start', paddingVertical: space.xs, paddingRight: space.sm }}>
      <Ionicons name="chevron-back" size={16} color={colors.accent} />
      <Text style={{ color: colors.accent, fontSize: font.small + 1, fontWeight: '600' }}>{t('admin.backToMenu')}</Text>
    </LinkBox>
  );
}
