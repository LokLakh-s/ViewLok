// The intros before the item, in the Android app and on a TV (lib/intros.ts, useIntros.ts): each video full screen, one
// after the other through ExoPlayer (expo-video), then `onDone`; « Passer l'intro » unless the administrator locked
// them (the only thing to focus: a remote's first press lands on it). One the device cannot read is passed: the item
// never waits on an intro. The web's: IntroStage.tsx.

import { useEffect, useMemo, useState } from 'react';
import { BackHandler, Text, View } from 'react-native';
import { createVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { gatewayUrl } from '@/lib/config';
import { introUrl } from '@/lib/intros';
import { Pressable } from '@/ui/Pressable';
import type { IntroPlan } from './useIntros';

export function IntroStage({ plan, onDone, onLeave }: { plan: IntroPlan; onDone(): void; onLeave(): void }) {
  const [index, setIndex] = useState(0);
  const intro = plan.intros[index];
  const player = useMemo(() => createVideoPlayer(null), []);

  useEffect(() => () => player.release(), [player]);
  useEffect(() => {
    if (!intro) {
      onDone();
      return undefined;
    }
    const next = () => (index + 1 < plan.intros.length ? setIndex(index + 1) : onDone());
    const subs = [
      player.addListener('playToEnd', next),
      player.addListener('statusChange', ({ status }) => { if (status === 'error') next(); }),
    ];
    player.replace({ uri: introUrl(gatewayUrl(), intro.Id), contentType: 'progressive' }, true);
    player.play();
    return () => subs.forEach((s) => s.remove());
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  // Android's back button leaves the player.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onLeave();
      return true;
    });
    return () => sub.remove();
  }, [onLeave]);

  return (
    <View accessibilityLabel={t('member.player.introLabel')} style={{ flex: 1, backgroundColor: '#000' }}>
      {intro ? <VideoView player={player} nativeControls={false} contentFit="contain" style={{ flex: 1 }} /> : null}
      {intro && !plan.locked ? (
        <Pressable accessibilityRole="button" onPress={onDone}
          style={({ pressed }) => ({
            position: 'absolute', right: 24, bottom: 32, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 18,
            borderRadius: 999, borderWidth: 1.5, borderColor: '#fff', backgroundColor: pressed ? 'rgba(255,255,255,0.25)' : 'rgba(7,13,10,0.85)',
          })}>
          <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700' }}>{t('member.player.skipIntro')}</Text>
          <Ionicons name="play-skip-forward" size={18} color="#fff" />
        </Pressable>
      ) : null}
    </View>
  );
}
