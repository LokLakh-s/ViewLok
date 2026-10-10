// What a « Regarder ensemble » group is doing, in words (the web and Android panels).

import { t } from '@/i18n';
import type { TogetherState } from '@/lib/playback/together';

/** What the group is doing, in words. */
export function togetherLine(s: TogetherState): string {
  if (s.phase === 'error') return t(`player.together.errors.${s.notice?.reason === 'GroupDoesNotExist' ? 'gone' : s.notice?.reason === 'LibraryAccessDenied' ? 'library' : 'other'}`);
  if (s.phase === 'left') return t('player.together.left');
  if (s.phase === 'connecting' || s.phase === 'joining') return t('player.together.joining');
  // Alone in it: whom to invite first, whatever the video does.
  if (s.participants.length < 2) return t('player.together.alone');
  if (s.phase === 'waiting') return t('player.together.waiting');
  return t('player.together.watching', { count: s.participants.length });
}
