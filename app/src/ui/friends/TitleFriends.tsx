// A title's friends (decided 20/10/2026; lib/friends.ts), on its page, the catalogue's as the library's: « Aimé par
// Bob · Vu par Chloé » under the actions (those friends who show it), and « Recommander » in the row, which lists
// the member's friends to send it to (their bell opens the title). ViewLok's server only, never a child.

import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { friendsApi, friendsHref, friendsLine, type FriendDto, type FriendsOnTitleDto, type RecommendBody } from '@/lib/friends';
import { jellycrowd } from '@/lib/jellycrowd';
import { JellyCrowdError } from '@/lib/jellycrowd/client';
import { Avatar } from '../admin/accounts/Avatar';
import { Modal } from '../jellycrowd/member/Modal';
import { Body, Button, type PressState } from '../kit';
import { useNav } from '../nav/NavState';
import { colors, font, radius, space } from '../theme';
import { ActionIcon } from '../title/Actions';

/** Whether the member has friends at all here: ViewLok's server, the catalogue open, not a child. */
export const useFriendsOpen = () => useNav().rights.viewing === true;

/** « Aimé par Bob · Vu par Chloé, Emma », with their faces; nothing when no friend shows it. */
export function FriendsOnTitle({ mediaType, tmdbId }: { mediaType: string; tmdbId: number }) {
  const open = useFriendsOpen();
  const [on, setOn] = useState<FriendsOnTitleDto | null>(null);
  useEffect(() => {
    setOn(null);
    if (!open || !(tmdbId > 0)) return;
    const controller = new AbortController();
    friendsApi.onTitle(jellycrowd, mediaType, tmdbId, controller.signal).then(setOn, () => undefined);
    return () => controller.abort();
  }, [open, mediaType, tmdbId]);
  const line = on ? friendsLine(on, (key, names) => t(`member.friendsOnTitle.${key}`, { names })) : null;
  if (!on || !line) return null;
  const faces = [...new Map([...on.Liked, ...on.Watched].map((f) => [f.UserId, f])).values()].slice(0, 4);
  return (
    <View role="note" aria-label={line} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
      <View aria-hidden style={{ flexDirection: 'row' }}>
        {faces.map((f, i) => (
          <View key={f.UserId} style={{ marginLeft: i ? -8 : 0, borderRadius: 14, borderWidth: 2, borderColor: colors.bg }}>
            <Avatar account={{ Id: f.UserId, Name: f.Name }} size={24} />
          </View>
        ))}
      </View>
      <Text style={{ color: colors.textDim, fontSize: font.small + 1, flexShrink: 1 }}>{line}</Text>
    </View>
  );
}

/** One friend in the list: their face, their name, « Envoyer » then what happened. */
function FriendChoice({ friend, title }: { friend: FriendDto; title: RecommendBody }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'already' | 'failed'>('idle');
  const send = async () => {
    setState('busy');
    try {
      await friendsApi.recommend(jellycrowd, friend.UserId, title);
      setState('sent');
    } catch (e) {
      setState(e instanceof JellyCrowdError && e.status === 409 ? 'already' : 'failed');
    }
  };
  const done = state === 'sent' || state === 'already';
  return (
    <View role="listitem" aria-label={friend.Name} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs }}>
      <Avatar account={{ Id: friend.UserId, Name: friend.Name }} size={36} />
      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '600' }}>{friend.Name}</Text>
      {done || state === 'failed' ? (
        <Text role="status" style={{ color: state === 'failed' ? colors.danger : colors.accent, fontSize: font.small, fontWeight: '600' }}>
          {t(state === 'sent' ? 'member.recommend.sent' : state === 'already' ? 'member.recommend.already' : 'member.common.failed')}
        </Text>
      ) : null}
      {!done ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('member.recommend.sendTo', { name: friend.Name })} disabled={state === 'busy'} onPress={() => void send()}
          style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: space.xs, paddingHorizontal: space.md,
            borderRadius: radius.sm, backgroundColor: hovered ? colors.accent : `${colors.accent}22` })}>
          {state === 'busy' ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="paper-plane-outline" size={15} color={colors.text} />}
          <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{t('member.recommend.send')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function RecommendDialog({ title, onClose }: { title: RecommendBody; onClose(): void }) {
  const router = useRouter();
  const [friends, setFriends] = useState<FriendDto[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    friendsApi.mine(jellycrowd, controller.signal).then((m) => setFriends(m.Friends), () => setFailed(true));
    return () => controller.abort();
  }, []);
  return (
    <Modal title={t('member.recommend.title', { title: title.Title })} onClose={onClose} closeLabel={t('member.recommend.close')} width={440}>
      {failed ? <Body>{t('member.common.failed')}</Body>
        : !friends ? <ActivityIndicator color={colors.accent} />
        : friends.length === 0 ? (
          <View style={{ gap: space.md }}>
            <Body>{t('member.recommend.noFriends')}</Body>
            <Button title={t('member.recommend.addFriends')} icon="people-outline" onPress={() => { onClose(); router.push(friendsHref); }} />
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <Body dim>{t('member.recommend.hint')}</Body>
            <View role="list" aria-label={t('member.friends.list')}>
              {friends.map((f) => <FriendChoice key={f.UserId} friend={f} title={title} />)}
            </View>
          </View>
        )}
    </Modal>
  );
}

/** « Recommander », in a title's row of actions. */
export function RecommendAction({ title }: { title: RecommendBody | null }) {
  const open = useFriendsOpen();
  const [dialog, setDialog] = useState(false);
  if (!open || !title || !(title.TmdbId > 0)) return null;
  return (
    <>
      <ActionIcon icon="paper-plane-outline" label={t('member.recommend.button')} accessibilityLabel={t('member.recommend.label', { title: title.Title })}
        onPress={() => setDialog(true)} />
      {dialog ? <RecommendDialog title={title} onClose={() => setDialog(false)} /> : null}
    </>
  );
}
