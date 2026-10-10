// "Lecture" and "Sous-titres" of "Réglages": the member's own settings that ViewLok's player reads, as jellyfin-web's
// pages of the same names (lib/jellyfin/userSettings.ts). Drawn and saved as the administration's settings forms
// (ui/admin/server/ServerForm.tsx): the configuration read again before a save, only the changed fields put over it.

import { useMemo } from 'react';
import { t, type Key } from '@/i18n';
import { jellyfin } from '@/lib/jellyfin';
import type { FieldGroup, FormOptions } from '@/lib/jellyfin/server/form';
import { configSource, JUMP_LENGTHS, languageChoices, playbackSource, userSettingsApi } from '@/lib/jellyfin/userSettings';
import { STILL_WATCHING_CHOICES, STILL_WATCHING_PREF } from '@/lib/playback/stillWatching';
import { useSession } from '@/lib/session';
import { ServerFormScreen } from '../admin/server/ServerForm';
import { PrefsPage } from './PrefsPage';
import { SubtitleStyleCard } from './SubtitleStyle';

const MODES = ['Default', 'Smart', 'OnlyForced', 'Always', 'None'] as const;

/** The languages, "N'importe quelle langue" first (and, for audio, "Langue d'origine"). */
async function loadLanguages(signal: AbortSignal): Promise<FormOptions> {
  const cultures = await userSettingsApi.cultures(jellyfin, signal);
  const named = (list: ReturnType<typeof languageChoices>) => list.map((c) => (c.value === '' ? { ...c, text: t('prefs.playback.anyLanguage') }
    : c.value === 'OriginalLanguage' ? { ...c, text: t('prefs.playback.originalLanguage') } : c));
  return { audioLanguages: named(languageChoices(cultures, true)), subtitleLanguages: named(languageChoices(cultures, false)) };
}

function usePlaybackGroups(): FieldGroup[] {
  return useMemo(() => [
    {
      id: 'audio',
      heading: 'prefs.playback.audio',
      fields: [
        { key: 'config.AudioLanguagePreference', kind: 'select', options: 'audioLanguages', label: 'prefs.playback.audioLanguage' },
        { key: 'config.PlayDefaultAudioTrack', kind: 'check', label: 'prefs.playback.defaultTrack' },
      ],
    },
    {
      id: 'chaining',
      heading: 'prefs.playback.chaining',
      fields: [
        { key: 'config.EnableNextEpisodeAutoPlay', kind: 'check', label: 'prefs.playback.nextEpisode' },
        // « Tu regardes toujours ? » (lib/playback/stillWatching.ts): only when episodes follow by themselves.
        {
          key: `web.CustomPrefs.${STILL_WATCHING_PREF}`, kind: 'select', label: 'prefs.playback.stillWatching', hint: 'prefs.playback.stillWatchingHint',
          choices: STILL_WATCHING_CHOICES.map((v) => ({ value: v, text: v === 'never' ? t('prefs.playback.never') : t('prefs.playback.afterEpisodes', { count: Number(v) }) })),
          when: (draft) => draft['config.EnableNextEpisodeAutoPlay'] === true,
        },
        { key: 'config.RememberAudioSelections', kind: 'check', label: 'prefs.playback.rememberAudio', hint: 'prefs.playback.rememberAudioHint' },
        { key: 'config.RememberSubtitleSelections', kind: 'check', label: 'prefs.playback.rememberSubtitles', hint: 'prefs.playback.rememberSubtitlesHint' },
      ],
    },
    {
      id: 'jumps',
      heading: 'prefs.playback.jumps',
      intro: 'prefs.playback.jumpsIntro',
      fields: (['forward', 'back'] as const).map((way) => ({
        key: `web.CustomPrefs.${way === 'forward' ? 'skipForwardLength' : 'skipBackLength'}`,
        kind: 'select' as const,
        label: `prefs.playback.${way}` as Key,
        choices: JUMP_LENGTHS.map((ms) => ({ value: String(ms), text: t('prefs.playback.seconds', { count: ms / 1000 }) })),
      })),
    },
  ], []);
}

export function PlaybackScreen() {
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const source = useMemo(() => playbackSource(jellyfin, userId), [userId]);
  const groups = usePlaybackGroups();
  return (
    <ServerFormScreen title={t('prefs.playback.title')} subtitle={t('prefs.playback.intro')} groups={groups} source={source}
      loadOptions={loadLanguages} frame={WidePage} columns />
  );
}

const SUBTITLES: FieldGroup[] = [
  {
    id: 'subtitles',
    heading: 'prefs.subtitles.which',
    intro: 'prefs.subtitles.whichIntro',
    fields: [
      { key: 'SubtitleLanguagePreference', kind: 'select', options: 'subtitleLanguages', label: 'prefs.subtitles.language' },
      {
        key: 'SubtitleMode', kind: 'select', label: 'prefs.subtitles.mode',
        choices: MODES.map((m) => ({ value: m, label: `prefs.subtitles.modes.${m}` as Key })),
        choiceHints: Object.fromEntries(MODES.map((m) => [m, `prefs.subtitles.modeHints.${m}` as Key])),
      },
    ],
  },
];

/** A settings page at the whole width (its blocks side by side as the room allows, 21/10/2026). */
function WidePage(page: Parameters<typeof PrefsPage>[0]) {
  return <PrefsPage {...page} wide />;
}

/** The page of "Sous-titres": the account's choices (the form), then this device's style (21/10/2026), wide. */
function SubtitlesPage({ children, ...page }: Parameters<typeof PrefsPage>[0]) {
  return (
    <PrefsPage {...page} wide>
      {children}
      <SubtitleStyleCard />
    </PrefsPage>
  );
}

export function SubtitlesScreen() {
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const source = useMemo(() => configSource(jellyfin, userId), [userId]);
  return (
    <ServerFormScreen title={t('prefs.subtitles.title')} subtitle={t('prefs.subtitles.intro')} groups={SUBTITLES} source={source}
      loadOptions={loadLanguages} frame={SubtitlesPage} />
  );
}
