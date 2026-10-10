// « Regarder ensemble » over the web player (useTogether.ts): where the group stands (waiting for the others, playing
// together), who is in it, a friend to invite (their bell joins this group), and « Quitter le groupe ». DOM, as the rest
// of the web player's layers; always dark (ui/theme.ts playerColors).

import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { friendsApi, type FriendDto } from '@/lib/friends';
import { jellycrowd } from '@/lib/jellycrowd';
import { playerColors as colors, radius } from '../theme';
import { togetherLine } from './togetherLine';
import type { Together } from './useTogether';

export { togetherLine };

function InviteRow({ friend, onInvite }: { friend: FriendDto; onInvite(): Promise<boolean> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  return (
    <li aria-label={friend.Name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}>
      <span aria-hidden style={{ width: 28, height: 28, borderRadius: 14, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(255,255,255,0.12)', fontSize: 13, fontWeight: 800 }}>{friend.Name.slice(0, 1).toUpperCase()}</span>
      <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{friend.Name}</span>
      {state === 'done' ? (
        <span role="status" style={{ fontSize: 13, color: colors.accent, fontWeight: 700 }}>{t('player.together.invited')}</span>
      ) : (
        <button type="button" aria-label={t('player.together.inviteName', { name: friend.Name })} disabled={state === 'busy'}
          onClick={() => {
            setState('busy');
            void onInvite().then((ok) => setState(ok ? 'done' : 'failed'));
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 999, border: 'none', cursor: 'pointer',
            background: state === 'failed' ? colors.danger : colors.accent, color: colors.accentText, fontSize: 13, fontWeight: 800 }}>
          <Ionicons name="paper-plane-outline" size={14} color={colors.accentText} />
          {t(state === 'failed' ? 'player.together.retry' : 'player.together.invite')}
        </button>
      )}
    </li>
  );
}

export function TogetherPanel({ together, title, top, right, onClose }: {
  together: Together;
  title: string;
  top: number;
  right: number;
  onClose(): void;
}) {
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
    <section role="dialog" aria-label={t('player.together.title')}
      style={{ position: 'absolute', top, right, zIndex: 6, width: 320, maxWidth: 'calc(100vw - 24px)', maxHeight: '70vh', overflowY: 'auto', padding: 16,
        borderRadius: radius.lg, background: 'rgba(12,18,15,0.94)', border: '1px solid rgba(255,255,255,0.14)', boxShadow: '0 12px 32px rgba(0,0,0,0.6)',
        color: colors.text, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Ionicons name="people" size={20} color={colors.accent} />
        <h2 style={{ flex: 1, margin: 0, fontSize: 16, fontWeight: 800 }}>{t('player.together.title')}</h2>
        <button type="button" aria-label={t('player.together.close')} onClick={onClose}
          style={{ width: 32, height: 32, borderRadius: 16, border: 'none', background: 'transparent', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close" size={20} color={colors.text} />
        </button>
      </div>
      <p role="status" style={{ margin: 0, fontSize: 14, color: s.phase === 'error' ? colors.danger : colors.textDim, lineHeight: 1.4 }}>{togetherLine(s)}</p>
      {s.participants.length ? (
        <div>
          <h3 style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.textDim }}>{t('player.together.who')}</h3>
          <ul aria-label={t('player.together.who')} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {s.participants.map((name) => (
              <li key={name} style={{ padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.1)', fontSize: 13, fontWeight: 600 }}>{name}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {inGroup ? (
        <div>
          <h3 style={{ margin: '0 0 2px', fontSize: 12, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.textDim }}>{t('player.together.inviteTitle')}</h3>
          {friends === null ? null : others.length === 0 ? (
            <p style={{ margin: '4px 0 0', fontSize: 13, color: colors.textDim }}>{t(friends.length ? 'player.together.allIn' : 'player.together.noFriends')}</p>
          ) : (
            <ul aria-label={t('player.together.inviteTitle')} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {others.map((f) => <InviteRow key={f.UserId} friend={f} onInvite={() => together.invite(f.UserId, title)} />)}
            </ul>
          )}
        </div>
      ) : null}
      {inGroup ? (
        <button type="button" onClick={together.leave}
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 999, cursor: 'pointer',
            background: 'transparent', border: `1.5px solid ${colors.danger}`, color: colors.text, fontSize: 13, fontWeight: 700 }}>
          <Ionicons name="exit-outline" size={16} color={colors.danger} />
          {t('player.together.leave')}
        </button>
      ) : null}
    </section>
  );
}
