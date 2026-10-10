// JellyCrowd's part of the navigation, as its header has it in jellyfin-web (Web/header.js):
//
// - the announcement (icon "campaign"), shown when there is an announcement or a poll: its
//   colour says the level, a red dot that it is new (until opened; the last one opened is
//   kept on this device), a counter the polls still owed an answer. Its panel holds the
//   text and the polls. The first poll still owed an answer is also put in front of the
//   member once per session ("Plus tard" holds until the next visit). An administrator always
//   has the button, and edits the announcement right in its panel (AnnouncementEditor.tsx, asked
//   09/10/2026 in place of an admin screen; JellyCrowd's header had its editor there too).
// - the bell: the unread notifications, refreshed every 15 s; opening the list marks
//   everything read; "Tout effacer", one at a time, and the way to the notification settings.
//   A notification opens what it is about (notificationTarget, asked 09/10/2026): its poll, the
//   title in the library, the request in "Mes demandes", "Mes médias", the reports.
//
// Only when the catalogue is open to the member (JellyCrowd's header does not show either
// otherwise). The state lives in MemberBarProvider, mounted once by the signed-in layout:
// the buttons sit in the sidebar or in the phone's header (MemberButtons), the panels open
// beside the sidebar, or over the whole screen on a phone and in the Android app (asked 11/10/2026: in the app they
// opened as an empty band at the bottom; MemberOverlays), and a panel open in one layout stays open in the other.

import { brickNotificationPlaces } from '@/bricks/installed';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal as RNModal, Platform, ScrollView, Text, View, type TextStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { announcementBlocks, isNewAnnouncement, SEEN_ANNOUNCEMENT_KEY } from '@/lib/jellycrowd/announcement';
import { openOutside } from '../ExternalLink';
import { badgeText, notificationTarget, notificationTone, type NotificationTarget, type NotificationTone, type UserNotification } from '@/lib/jellycrowd/notifications';
import { pollDismiss, pollsAwaitingAnswer, pollToPrompt, type PollViewDto, type SessionStore } from '@/lib/jellycrowd/polls';
import { notificationSettingsHref } from '@/lib/jellycrowd/routes';
import type { Announcement } from '@/lib/jellycrowd/settings';
import { useJellyCrowdSettings } from '@/lib/jellycrowd/useAccess';
import { useNotifications, usePolls } from '@/lib/jellycrowd/useFeed';
import { useMyRequests } from '@/lib/jellycrowd/useMine';
import { onBellRequest } from '@/lib/notificationLink';
import { isNative } from '@/lib/platform';
import { persistentStore, tabStore } from '@/lib/storage';
import { IconButton, type IconName, type PressState } from '../../kit';
import { useNavFrame } from '../../layout';
import { colors, font, radius, space, themed } from '../../theme';
import { AnnouncementEditor } from './AnnouncementEditor';
import { Modal } from './Modal';
import { PollBlock } from './PollBlock';
import { RichText } from './RichText';
import { useViewport } from '@/lib/uiScale';

const LEVEL_COLOUR: Record<Announcement['level'], string> = themed(() => ({ green: colors.accent, yellow: colors.gold, red: colors.danger }));
const TONE: Record<NotificationTone, { icon: IconName; color: string }> = themed(() => ({
  good: { icon: 'checkmark-circle', color: colors.accent },
  bad: { icon: 'close-circle', color: colors.danger },
  warn: { icon: 'warning', color: colors.gold },
  report: { icon: 'alert-circle', color: colors.gold },
  poll: { icon: 'stats-chart', color: colors.info },
  friend: { icon: 'people', color: colors.accent },
  liked: { icon: 'heart', color: colors.accent },
  other: { icon: 'notifications', color: colors.textDim },
}));

const session: SessionStore = { get: (k) => tabStore.get(k), set: (k, v) => tabStore.set(k, v) };

type Panel = 'announcement' | 'bell';

function useMemberBarState(enabled: boolean) {
  const settings = useJellyCrowdSettings();
  const notifications = useNotifications(enabled);
  const polls = usePolls(enabled);
  const [open, setOpen] = useState<Panel | null>(null);
  const [modalPoll, setModalPoll] = useState<{ id: string; prompt: boolean } | null>(null);
  const [seen, setSeen] = useState(() => persistentStore.get(SEEN_ANNOUNCEMENT_KEY));
  const announcement = enabled ? settings?.announcement ?? null : null;
  const isAdmin = enabled && settings?.isAdmin === true;

  // The takeover: the first poll still owed an answer, once per session.
  useEffect(() => {
    if (!enabled || modalPoll || !polls.loaded) return;
    const poll = pollToPrompt(polls.polls, session);
    if (poll) setModalPoll({ id: poll.Id, prompt: true });
  }, [polls.polls, polls.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // The catalogue closed to the member meanwhile: nothing stays open.
  useEffect(() => { if (!enabled) { setOpen(null); setModalPoll(null); } }, [enabled]);

  /** An announcement read (or written) on this device: no "new" dot for it. */
  const markSeen = useCallback((text: string) => {
    persistentStore.set(SEEN_ANNOUNCEMENT_KEY, text.trim());
    setSeen(text.trim());
  }, []);
  const toggleAnnouncement = useCallback(() => {
    setOpen((o) => (o === 'announcement' ? null : 'announcement'));
    if (announcement) markSeen(announcement.text);
  }, [announcement, markSeen]);
  const openNotifications = notifications.open;
  const toggleBell = useCallback(() => {
    const opening = open !== 'bell';
    setOpen(opening ? 'bell' : null);
    if (opening) openNotifications().catch(() => {});
  }, [open, openNotifications]);

  // A notification tapped on the phone whose way is a poll, or none (lib/notificationLink.ts): opened here.
  useEffect(() => {
    if (!enabled) return undefined;
    return onBellRequest((r) => {
      if ('pollId' in r) setModalPoll({ id: r.pollId, prompt: false });
      else {
        setOpen('bell');
        openNotifications().catch(() => {});
      }
    });
  }, [enabled, openNotifications]);

  return { enabled, settings, notifications, polls, open, setOpen, modalPoll, setModalPoll, announcement, isAdmin, seen, markSeen, toggleAnnouncement, toggleBell };
}

type MemberBarState = ReturnType<typeof useMemberBarState>;
const MemberBarContext = createContext<MemberBarState | null>(null);

/** The member bar's state for the signed-in area; `enabled` while the catalogue is open to the member. */
export function MemberBarProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const state = useMemberBarState(enabled);
  return <MemberBarContext.Provider value={state}>{children}</MemberBarContext.Provider>;
}

function useMemberBar(): MemberBarState {
  const state = useContext(MemberBarContext);
  if (!state) throw new Error('MemberBar outside MemberBarProvider');
  return state;
}

/** A round icon button, with what sits on its corners (a counter, a dot). */
function BarButton({ icon, label, color, expanded, size, onPress, children }: {
  icon: IconName; label: string; color?: string; expanded: boolean; size: number; onPress(): void; children?: ReactNode;
}) {
  return (
    // At the sidebar's bottom (and the narrow screen's bar, never on a TV): ⬇ stays there on a TV (ui/Pressable.tsx).
    <Pressable accessibilityRole="button" accessibilityLabel={label} aria-haspopup="dialog" aria-expanded={expanded} onPress={onPress} holdFocus="down"
      style={({ hovered }: PressState) => ({ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: hovered || expanded ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name={icon} size={Math.round(size * 0.55)} color={color ?? colors.text} />
      {children}
    </Pressable>
  );
}

function Counter({ text, color = colors.danger, side = 'right' }: { text: string; color?: string; side?: 'left' | 'right' }) {
  return (
    <View aria-hidden style={{ position: 'absolute', top: 0, [side]: -2, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4, backgroundColor: color,
      alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.bg }}>
      <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800', lineHeight: 12 }}>{text}</Text>
    </View>
  );
}

/** The announcement's and the bell's buttons (nothing while the catalogue is not open to the member). */
export function MemberButtons({ size = 36 }: { size?: number }) {
  const { enabled, notifications, polls, open, announcement, isAdmin, seen, toggleAnnouncement, toggleBell } = useMemberBar();
  if (!enabled) return null;
  const awaiting = pollsAwaitingAnswer(polls.polls).length;
  const isNew = isNewAnnouncement(announcement, seen);
  const unread = badgeText(notifications.data?.Unread);
  // An administrator always: the announcement is written from its panel.
  const showAnnouncement = !!announcement || polls.polls.length > 0 || isAdmin;
  const level = announcement && announcement.level !== 'green' ? LEVEL_COLOUR[announcement.level] : undefined;
  const label = [t('member.announcement.button'), isNew ? t('member.announcement.newDot') : null,
    awaiting ? t('member.announcement.pollsWaiting', { count: awaiting }) : null].filter(Boolean).join(', ');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {showAnnouncement && (
        <BarButton icon={open === 'announcement' ? 'megaphone' : 'megaphone-outline'} label={label} color={awaiting ? colors.info : level} size={size}
          expanded={open === 'announcement'} onPress={toggleAnnouncement}>
          {isNew ? <View aria-hidden style={{ position: 'absolute', top: size * 0.14, right: size * 0.14, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.danger, borderWidth: 1.5, borderColor: colors.bg }} /> : null}
          {awaiting ? <Counter text={awaiting > 9 ? '9+' : String(awaiting)} color="#2f80c0" side="left" /> : null}
        </BarButton>
      )}
      <BarButton icon={open === 'bell' ? 'notifications' : 'notifications-outline'} expanded={open === 'bell'} size={size} onPress={toggleBell}
        label={unread ? `${t('member.bell.button')}, ${t('member.bell.unread', { count: notifications.data?.Unread ?? 0 })}` : t('member.bell.button')}>
        {unread ? <Counter text={unread} /> : null}
      </BarButton>
    </View>
  );
}

/**
 * A panel by its button: beside the sidebar, at the bottom where its buttons are. On a phone (and in the Android app,
 * where a page's `position: fixed` does not exist), the whole screen: its title, a close button, Android's back button.
 * A click elsewhere or Escape closes the side panel - unless `locked` (an edit under way: only its own buttons end it,
 * nothing typed is lost by a stray click); full screen, a locked panel has no close button, and the back button does
 * `onBack` (the edit's own cancel).
 */
/** Whether the panel shows its own title row (full screen): the content's rows then leave their title out. */
const FullPanel = createContext(false);

function PanelBox({ label, onClose, width, locked = false, onBack, children }: {
  label: string; onClose(): void; width: number; locked?: boolean; onBack?(): void; children: ReactNode;
}) {
  const frame = useNavFrame();
  const { height, width: windowWidth } = useViewport();
  const insets = useSafeAreaInsets();
  const full = isNative || frame.left === 0;
  useEffect(() => {
    if (Platform.OS !== 'web' || locked) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, locked]);
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingLeft: space.lg, paddingRight: space.sm,
      borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.title - 4, fontWeight: '800' }}>{label}</Text>
      {locked ? <View style={{ height: 40 }} /> : <IconButton icon="close" label={t('member.common.close')} onPress={onClose} />}
    </View>
  );
  if (isNative) {
    return (
      <RNModal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={locked ? (onBack ?? (() => {})) : onClose}>
        <View accessibilityLabel={label} style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
          {header}
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space.lg }} keyboardShouldPersistTaps="handled">
            <FullPanel.Provider value>{children}</FullPanel.Provider>
          </ScrollView>
        </View>
      </RNModal>
    );
  }
  // The web: one tree in both layouts (a panel open while the window narrows keeps what is typed in it), only its
  // place and its title row change.
  const place = full
    ? { top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg }
    : { left: frame.left + space.sm, bottom: space.md, width: Math.min(width, windowWidth - frame.left - space.sm * 2), maxHeight: Math.round(height * 0.78),
      backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, boxShadow: '0 12px 32px rgba(0,0,0,0.5)' };
  return (
    <>
      {full ? null : (
        <Pressable accessible={false} tabIndex={-1} onPress={locked ? undefined : onClose} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, cursor: 'default', zIndex: 30 } as object} />
      )}
      <View role="dialog" aria-label={label} style={{ position: 'fixed', zIndex: 31, overflow: 'hidden', ...place } as object}>
        {full ? header : null}
        <ScrollView style={full ? { flex: 1 } : undefined} contentContainerStyle={{ paddingBottom: full ? space.lg : space.sm }}>
          <FullPanel.Provider value={full}>{children}</FullPanel.Provider>
        </ScrollView>
      </View>
    </>
  );
}

/** A row's title in a panel, or only the space it takes when the panel shows its own (full screen). */
function PanelTitle({ text, heading = true, style }: { text: string; heading?: boolean; style: TextStyle }) {
  const full = useContext(FullPanel);
  if (full) return <View style={{ flex: 1 }} />;
  return <Text accessibilityRole={heading ? 'header' : undefined} style={{ flex: 1, ...style }}>{text}</Text>;
}

function AnnouncementText({ announcement }: { announcement: Announcement }) {
  const blocks = useMemo(() => announcementBlocks(announcement.text), [announcement.text]);
  const style = { color: colors.text, fontSize: font.body, lineHeight: 22 } as const;
  return (
    <View style={{ gap: space.xs }}>
      {blocks.map((b, i) => (b.kind === 'line'
        ? <RichText key={i} runs={b.runs.length ? b.runs : [{ text: ' ' }]} style={style} />
        : (
          <View key={i} role="list" style={{ gap: 2 }}>
            {b.items.map((runs, k) => (
              <View key={k} role="listitem" style={{ flexDirection: 'row', gap: space.sm }}>
                <Text style={style}>•</Text>
                <RichText runs={runs} style={{ ...style, flex: 1 }} />
              </View>
            ))}
          </View>
        )))}
    </View>
  );
}

function NotificationRow({ n, onClear, onOpen, openLabel, opens = 'page' }: {
  n: UserNotification; onClear(): void; onOpen?(): void; openLabel?: string;
  /** A poll opens over the page (a button), anything else is another page (a link). */
  opens?: 'poll' | 'page';
}) {
  const tone = TONE[notificationTone(n.Event, brickNotificationPlaces)];
  const content = (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{n.Title}</Text>
      {n.Message ? <Text style={{ color: colors.text, fontSize: font.small, lineHeight: 18 }}>{n.Message}</Text> : null}
      {n.CreatedAt ? <Text style={{ color: colors.textDim, fontSize: 12 }}>{new Date(n.CreatedAt).toLocaleString()}</Text> : null}
    </View>
  );
  return (
    <View role="listitem" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md,
      backgroundColor: n.Read ? 'transparent' : `${colors.accent}12`, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Ionicons name={tone.icon} size={18} color={tone.color} style={{ marginTop: 1 }} />
      {onOpen ? (
        // The whole text leads where the notification is about; a chevron says so.
        <Pressable accessibilityRole={opens === 'poll' ? 'button' : 'link'} accessibilityLabel={openLabel} onPress={onOpen}
          style={({ hovered, pressed }: PressState) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs, borderRadius: radius.sm,
            marginVertical: -4, paddingVertical: 4, marginLeft: -4, paddingLeft: 4, backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
          {content}
          <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
        </Pressable>
      ) : content}
      <Pressable accessibilityRole="button" accessibilityLabel={`${t('member.bell.clearOne')} : ${n.Title}`} onPress={onClear} hitSlop={6}
        style={({ hovered }: PressState) => ({ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
        <Ionicons name="close" size={16} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

/** A target that can still be opened: a poll closed or deleted since is not. */
function reachable(target: NotificationTarget | null, polls: readonly PollViewDto[]): NotificationTarget | null {
  if (target?.kind === 'poll' && !polls.some((p) => p.Id === target.pollId)) return null;
  return target;
}

/** The accessible name of a notification's way: where it leads, and which notification. */
function openLabel(target: NotificationTarget, n: UserNotification): string {
  if (target.kind === 'poll') return `${t('member.bell.openPoll')} : ${n.Title}`;
  if (target.kind === 'outside') return t('explore.community.newTab', { label: n.Title });
  return t(target.label ?? (`member.bell.open.${target.place}` as Key), { title: n.Title });
}

/** An administrator's way into the announcement's editor: a pencil, or a pencil and its words. */
function EditButton({ label, text, color, onPress }: { label: string; text?: string; color: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 28, paddingHorizontal: text ? space.sm : 0,
        minWidth: 28, justifyContent: 'center', borderRadius: 14, backgroundColor: hovered ? 'rgba(127,127,127,0.25)' : 'transparent' })}>
      <Ionicons name="create-outline" size={17} color={color} />
      {text ? <Text style={{ color, fontSize: font.small, fontWeight: '700' }}>{text}</Text> : null}
    </Pressable>
  );
}

/** What the last save did ("Annonce enregistrée."), said once to a screen reader. */
function SavedLine({ text }: { text: string }) {
  return (
    <View role="status" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, paddingTop: space.sm }}>
      <Ionicons name="checkmark-circle" size={16} color={colors.accent} />
      <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

/** The panels and the poll in front of the page: mounted once, over everything, by the signed-in layout. */
export function MemberOverlays() {
  const router = useRouter();
  const { enabled, notifications, polls, open, setOpen, modalPoll, setModalPoll, announcement, isAdmin, markSeen } = useMemberBar();
  // The member's requests, while the bell is open: which one a notification is about (notificationTarget).
  const mine = useMyRequests(enabled && open === 'bell');
  const closePanel = useCallback(() => setOpen(null), [setOpen]);
  // The announcement's editor, and what its last save did; both gone with the panel.
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    if (open === 'announcement') return;
    setEditing(false);
    setSaved(null);
  }, [open]);
  if (!enabled) return null;
  const later = (poll: PollViewDto) => {
    pollDismiss(session, poll.Id);
    setModalPoll(null);
  };
  const modal = modalPoll ? polls.polls.find((p) => p.Id === modalPoll.id) ?? null : null;
  return (
    <>
      {open === 'announcement' && (
        <PanelBox label={t('member.announcement.title')} width={420} onClose={closePanel} locked={editing} onBack={() => setEditing(false)}>
          {editing ? (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Ionicons name="create-outline" size={16} color={colors.text} />
                <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.small, fontWeight: '800' }}>{t('admin.announcement.edit')}</Text>
              </View>
              <AnnouncementEditor onCancel={() => setEditing(false)} onSaved={(text) => {
                // Written here: not "new" for its author.
                if (text) markSeen(text);
                setSaved(text ? t('admin.announcement.saved') : t('admin.announcement.cleared'));
                setEditing(false);
              }} />
            </View>
          ) : announcement ? (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, backgroundColor: LEVEL_COLOUR[announcement.level] }}>
                <Ionicons name="megaphone" size={16} color={colors.accentText} />
                <Text style={{ flex: 1, color: colors.accentText, fontSize: font.small, fontWeight: '800' }}>
                  {t('member.announcement.title')} · {t(`member.announcement.levels.${announcement.level}`)}
                </Text>
                {isAdmin ? <EditButton label={t('admin.announcement.edit')} color={colors.accentText} onPress={() => { setSaved(null); setEditing(true); }} /> : null}
              </View>
              {saved ? <SavedLine text={saved} /> : null}
              <View style={{ padding: space.md }}><AnnouncementText announcement={announcement} /></View>
            </View>
          ) : isAdmin ? (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Ionicons name="megaphone-outline" size={16} color={colors.text} />
                <PanelTitle text={t('member.announcement.title')} heading={false} style={{ color: colors.text, fontSize: font.small, fontWeight: '800' }} />
                <EditButton label={t('admin.announcement.write')} text={t('admin.announcement.write')} color={colors.accent} onPress={() => { setSaved(null); setEditing(true); }} />
              </View>
              {saved ? <SavedLine text={saved} /> : null}
              <Text style={{ color: colors.textDim, fontSize: font.small, padding: space.md }}>{t('admin.announcement.none')}</Text>
            </View>
          ) : null}
          {polls.polls.map((p) => (
            <View key={p.Id} style={{ padding: space.md, borderTopWidth: 1, borderTopColor: colors.border, gap: space.xs }}>
              <Text style={{ color: colors.info, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('member.polls.title')}</Text>
              <PollBlock poll={p} onVote={(ids) => polls.vote(p.Id, ids)} />
            </View>
          ))}
        </PanelBox>
      )}
      {open === 'bell' && (
        <PanelBox label={t('member.bell.title')} width={380} onClose={closePanel}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md }}>
            <PanelTitle text={t('member.bell.title')} style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }} />
            {notifications.data?.Items.length ? (
              <Pressable accessibilityRole="button" onPress={() => { notifications.clearAll().catch(() => {}); }} hitSlop={4}>
                {({ hovered }: PressState) => <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700', textDecorationLine: hovered ? 'underline' : 'none' }}>{t('member.bell.clearAll')}</Text>}
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel={t('member.bell.settings')} hitSlop={4}
              onPress={() => { setOpen(null); router.push(notificationSettingsHref); }}
              style={({ hovered }: PressState) => ({ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
              <Ionicons name="settings-outline" size={18} color={colors.text} />
            </Pressable>
          </View>
          {!notifications.data && notifications.failed ? (
            <Text style={{ color: colors.textDim, fontSize: font.small, padding: space.md }}>{t('member.bell.failed')}</Text>
          ) : notifications.data && !notifications.data.Items.length ? (
            <Text style={{ color: colors.textDim, fontSize: font.small, paddingHorizontal: space.md, paddingBottom: space.md }}>{t('member.bell.empty')}</Text>
          ) : (
            <View role="list" aria-label={t('member.bell.title')}>
              {(notifications.data?.Items ?? []).map((n) => {
                const target = reachable(notificationTarget(n, mine.requests, brickNotificationPlaces), polls.polls);
                const go = target === null ? undefined : () => {
                  setOpen(null);
                  if (target.kind === 'poll') setModalPoll({ id: target.pollId, prompt: false });
                  else if (target.kind === 'outside') openOutside(target.url);
                  else router.push(target.href);
                };
                return (
                  <NotificationRow key={n.Id} n={n} onClear={() => { notifications.clearOne(n.Id).catch(() => {}); }}
                    onOpen={go} openLabel={target ? openLabel(target, n) : undefined} opens={target?.kind === 'poll' ? 'poll' : 'page'} />
                );
              })}
            </View>
          )}
        </PanelBox>
      )}
      {modal && (
        <Modal title={t('member.polls.title')} width={500} closeLabel={modalPoll?.prompt ? t('member.polls.later') : t('member.common.close')}
          onClose={() => (modalPoll?.prompt ? later(modal) : setModalPoll(null))}>
          <PollBlock poll={modal} onVote={(ids) => polls.vote(modal.Id, ids)}
            onLater={modalPoll?.prompt ? () => later(modal) : undefined} onDone={() => setModalPoll(null)} />
        </Modal>
      )}
    </>
  );
}
