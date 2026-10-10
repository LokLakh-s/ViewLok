// /player/[id]?startTicks=…&audio=…&subtitle=…: an item played full screen, without the
// navigation. `startTicks` is where to start (Jellyfin ticks, 10,000,000 per second; absent:
// from the start); `audio` and `subtitle` are stream indexes chosen beforehand (absent:
// the member's settings decide; subtitle=-1: none). `live=1`: a live TV channel ("TV en direct"). `together`: « Regarder
// ensemble » - "new" makes a group with this video, a group id joins it (a friend's invitation). `queue` and `at`: the
// play queue the video is in and its place there (lib/playback/queue.ts). Nothing plays before the session is
// open: the root layout leads a signed-out member to the sign-in screen. An item a brick plays itself opens its player
// instead (bricks/types.ts, usePlayer: the audiobooks', 11/11/2026): every « Lire » and « Reprendre » of ViewLok leads here.
// Before a film or a first episode played from the start, the server's intros (ui/player/useIntros.ts, IntroStage).

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSession } from '@/lib/session';
import { toSeconds } from '@/lib/playback/progress';
import { IntroStage } from '@/ui/player/IntroStage';
import { Player } from '@/ui/player/Player';
import { useIntros } from '@/ui/player/useIntros';
import { bricks } from '@/bricks/installed';

const integer = (v: string | string[] | undefined): number | undefined => {
  const s = Array.isArray(v) ? v[0] : v;
  return s !== undefined && /^-?\d{1,18}$/.test(s) ? Number(s) : undefined;
};

export default function PlayerScreen() {
  const params = useLocalSearchParams<{ id: string; startTicks?: string; audio?: string; subtitle?: string; live?: string; together?: string; queue?: string; at?: string }>();
  const together = params.together === 'new' || /^[0-9a-f]{32}$/i.test(params.together ?? '') ? params.together! : null;
  const { status, session } = useSession();
  // Not known after a few seconds (the server out of reach): played as before, as a video.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  const startTicks = Math.max(0, integer(params.startTicks) ?? 0);
  // The bricks' players first (their hooks, always the same ones in the same order); a live channel is the core's.
  const theirs = bricks.map((b) => b.usePlayer?.(params.id ?? '', startTicks > 0 ? toSeconds(startTicks) : undefined, waited) ?? null);
  if (status !== 'signedIn' || !session || !params.id) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (params.live !== '1') {
    // Whether one plays it is known first (the audiobooks': a short list).
    if (theirs.includes('wait')) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
    const player = theirs.find((x): x is ReactElement => x !== null && x !== 'wait');
    if (player) return player;
  }
  const at = integer(params.at);
  const queue = params.queue && /^[0-9a-z]{1,16}$/.test(params.queue) && at !== undefined && at >= 0 ? { key: params.queue, at } : null;
  const key = `${params.id}:${startTicks}:${together ?? ''}:${queue ? `${queue.key}@${queue.at}` : ''}`;
  return (
    <WithIntros key={key} itemId={params.id}
      start={{ startSeconds: toSeconds(startTicks), live: params.live === '1', together: together !== null, queueAt: queue?.at ?? null }}>
      <Player
        key={key}
        queue={queue}
        itemId={params.id}
        startSeconds={toSeconds(startTicks)}
        requested={{ audio: integer(params.audio), subtitle: integer(params.subtitle) }}
        userId={session.user.id}
        live={params.live === '1'}
        together={together}
      />
    </WithIntros>
  );
}

/** The intros first, when the server has some for this item; then the player. */
function WithIntros({ itemId, start, children }: { itemId: string; start: Parameters<typeof useIntros>[1]; children: ReactElement }) {
  const router = useRouter();
  const plan = useIntros(itemId, start);
  const [done, setDone] = useState(false);
  const finish = useCallback(() => setDone(true), []);
  const leave = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/')), [router]);
  if (plan === 'wait') return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!done && plan.intros.length) return <IntroStage plan={plan} onDone={finish} onLeave={leave} />;
  return children;
}
