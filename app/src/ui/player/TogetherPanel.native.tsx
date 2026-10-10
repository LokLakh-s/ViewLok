// « Regarder ensemble » over the Android player (useTogether.ts), as the web one (TogetherPanel.tsx) in native views:
// where the group stands, who is in it, a friend to invite, « Quitter le groupe ».

import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { friendsApi, type FriendDto } from '@/lib/friends';
import { jellycrowd } from '@/lib/jellycrowd';
import { playerColors as colors, radius, space } from '../theme';
import { togetherLine } from './togetherLine';
import type { Together } from './useTogether';

export { togetherLine };

function InviteRow({ friend, onInvite }: { friend: FriendDto; onInvite(): Promise<boolean> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  return (
    <View accessibilityLabel={friend.Name} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6 }}>
      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' }}>{friend.Name}</Text>
      {state === 'done' ? <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{t('player.together.invited')}</Text> : (
        <Pressable accessibilityRole="button" accessibilityLabel={t('player.together.inviteName', { name: friend.Name })} disabled={state === 'busy'}
          onPress={() => { setState('busy'); void onInvite().then((ok) => setState(ok ? 'done' : 'failed')); }}
          style={{ paddingVertical: 6, paddingHorizontal: 14, borderRadius: 999, backgroundColor: state === 'failed' ? colors.danger : colors.accent }}>
          <Text style={{ color: colors.accentText, fontSize: 14, fontWeight: '800' }}>{t(state === 'failed' ? 'player.together.retry' : 'player.together.invite')}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function TogetherPanel({ together, title, top, right, onClose }: { together: Together; title: string; top: number; right: number; onClose(): void }) {
  const s = together.state;
  const [friends, setFriends] = useState<FriendDto[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    friendsApi.mine(jellycrowd, controller.signal).then((m) => setFriends(m.Friends), () => setFriends([]));
    return () => controller.abort();
  }, []);
  const inGroup = s.groupId !== null && s.phase !== 'left' && s.phase !== 'error';
  const others = (friends ?? []).filter((f) => !s.participants.includes(f.Name));
  return (
    <View accessibilityLabel={t('player.together.title')} style={{ position: 'absolute', top, right, zIndex: 6, width: 320, maxWidth: '90%', maxHeight: '70%',
      borderRadius: radius.lg, backgroundColor: 'rgba(12,18,15,0.95)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Ionicons name="people" size={20} color={colors.accent} />
          <Text style={{ flex: 1, color: colors.text, fontSize: 17, fontWeight: '800' }}>{t('player.together.title')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('player.together.close')} onPress={onClose} hitSlop={8}>
            <Ionicons name="close" size={22} color={colors.text} />
          </Pressable>
        </View>
        <Text style={{ color: s.phase === 'error' ? colors.danger : colors.textDim, fontSize: 14, lineHeight: 20 }}>{togetherLine(s)}</Text>
        {s.participants.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {s.participants.map((name) => (
              <Text key={name} style={{ color: colors.text, fontSize: 13, fontWeight: '600', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 999,
                backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>{name}</Text>
            ))}
          </View>
        ) : null}
        {inGroup ? (
          <View>
            <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' }}>{t('player.together.inviteTitle')}</Text>
            {friends === null ? null : others.length === 0
              ? <Text style={{ color: colors.textDim, fontSize: 14, marginTop: 4 }}>{t(friends.length ? 'player.together.allIn' : 'player.together.noFriends')}</Text>
              : others.map((f) => <InviteRow key={f.UserId} friend={f} onInvite={() => together.invite(f.UserId, title)} />)}
          </View>
        ) : null}
        {inGroup ? (
          <Pressable accessibilityRole="button" onPress={together.leave}
            style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999,
              borderWidth: 1.5, borderColor: colors.danger }}>
            <Ionicons name="exit-outline" size={16} color={colors.danger} />
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>{t('player.together.leave')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}
