// Bibliothèques → Affichage, Métadonnées and NFO, as jellyfin-web 12.1 (src/apps/dashboard/routes/libraries/display,
// metadata, nfo): settings forms over the server's configuration and its "metadata" and "xbmcmetadata" parts.

import { t } from '@/i18n';
import { jellyfin } from '@/lib/jellyfin';
import { accountsApi } from '@/lib/jellyfin/accounts';
import { serverApi } from '@/lib/jellyfin/server/api';
import type { ConfigSource, FieldGroup, FormOptions } from '@/lib/jellyfin/server/form';
import { namedSource, systemSource } from '@/lib/jellyfin/server/sources';
import type { Config } from '@/lib/jellyfin/server/types';
import { ServerFormScreen } from './ServerForm';

/** Several configurations as one form, { part: config }; a save writes back only the parts that changed. */
function combined(parts: Record<string, ConfigSource>): ConfigSource {
  let read: Record<string, Config> = {};
  return {
    load: async (signal) => {
      const entries = await Promise.all(Object.entries(parts).map(async ([key, source]) => [key, await source.load(signal)] as const));
      read = Object.fromEntries(entries);
      return { ...read };
    },
    save: async (next) => {
      for (const [key, source] of Object.entries(parts)) {
        if (JSON.stringify(next[key]) !== JSON.stringify(read[key])) await source.save(next[key] as Config);
      }
    },
  };
}

const displaySource = combined({ system: systemSource, metadata: namedSource('metadata') });

const DISPLAY: FieldGroup[] = [{
  id: 'display',
  fields: [
    {
      key: 'metadata.UseFileCreationTimeForDateAdded', kind: 'select', bool: true, label: 'server.libraries.display.dateAdded', hint: 'server.libraries.display.dateAddedHint',
      choices: [{ value: 'false', label: 'server.libraries.display.dateScanned' }, { value: 'true', label: 'server.libraries.display.dateFile' }],
    },
    { key: 'system.EnableFolderView', kind: 'check', label: 'server.libraries.display.folderView', hint: 'server.libraries.display.folderViewHint' },
    { key: 'system.DisplaySpecialsWithinSeasons', kind: 'check', label: 'server.libraries.display.specials' },
    { key: 'system.EnableGroupingMoviesIntoCollections', kind: 'check', label: 'server.libraries.display.groupMovies', hint: 'server.libraries.display.groupMoviesHint' },
    { key: 'system.EnableGroupingShowsIntoCollections', kind: 'check', label: 'server.libraries.display.groupShows', hint: 'server.libraries.display.groupShowsHint' },
    { key: 'system.EnableExternalContentInSuggestions', kind: 'check', label: 'server.libraries.display.external', hint: 'server.libraries.display.externalHint' },
  ],
}];

export function LibraryDisplayScreen() {
  return <ServerFormScreen title={t('admin.sections.libraryDisplay')} groups={DISPLAY} source={displaySource} />;
}

const RESOLUTIONS = ['MatchSource', 'P2160', 'P1440', 'P1080', 'P720', 'P480', 'P360', 'P240', 'P144'];

const METADATA: FieldGroup[] = [
  {
    id: 'language',
    heading: 'server.libraries.metadata.preferred',
    intro: 'server.libraries.metadata.preferredIntro',
    fields: [
      { key: 'PreferredMetadataLanguage', kind: 'select', options: 'languages', label: 'server.libraries.metadata.language' },
      { key: 'MetadataCountryCode', kind: 'select', options: 'countries', label: 'server.libraries.metadata.country' },
    ],
  },
  {
    id: 'chapters',
    heading: 'server.libraries.metadata.chapters',
    fields: [
      { key: 'DummyChapterDuration', kind: 'int', min: 0, label: 'server.libraries.metadata.interval', hint: 'server.libraries.metadata.intervalHint' },
      {
        key: 'ChapterImageResolution', kind: 'select', label: 'server.libraries.metadata.resolution', hint: 'server.libraries.metadata.resolutionHint',
        choices: RESOLUTIONS.map((r) => (r === 'MatchSource' ? { value: r, label: 'server.libraries.metadata.matchSource' as const } : { value: r, text: `${r.slice(1)}p` })),
      },
    ],
  },
];

async function loadPlaces(signal: AbortSignal): Promise<FormOptions> {
  const [cultures, countries] = await Promise.all([serverApi.cultures(jellyfin, signal), serverApi.countries(jellyfin, signal)]);
  return {
    languages: [{ value: '', text: '' }, ...cultures.filter((c) => c.TwoLetterISOLanguageName && c.DisplayName)
      .sort((a, b) => a.DisplayName!.localeCompare(b.DisplayName!)).map((c) => ({ value: c.TwoLetterISOLanguageName!, text: c.DisplayName! }))],
    countries: [{ value: '', text: '' }, ...countries.filter((c) => c.TwoLetterISORegionName && c.DisplayName)
      .sort((a, b) => a.DisplayName!.localeCompare(b.DisplayName!)).map((c) => ({ value: c.TwoLetterISORegionName!, text: c.DisplayName! }))],
  };
}

export function LibraryMetadataScreen() {
  return <ServerFormScreen title={t('admin.sections.libraryMetadata')} groups={METADATA} source={systemSource} loadOptions={loadPlaces} />;
}

const NFO: FieldGroup[] = [{
  id: 'nfo',
  intro: 'server.libraries.nfo.intro',
  fields: [
    { key: 'UserId', kind: 'select', options: 'users', label: 'server.libraries.nfo.user', hint: 'server.libraries.nfo.userHint' },
    { key: 'SaveImagePathsInNfo', kind: 'check', label: 'server.libraries.nfo.imagePaths', hint: 'server.libraries.nfo.imagePathsHint' },
    { key: 'EnablePathSubstitution', kind: 'check', label: 'server.libraries.nfo.substitution', hint: 'server.libraries.nfo.substitutionHint' },
    { key: 'EnableExtraThumbsDuplication', kind: 'check', label: 'server.libraries.nfo.extraThumbs', hint: 'server.libraries.nfo.extraThumbsHint' },
  ],
}];

async function loadUsers(signal: AbortSignal): Promise<FormOptions> {
  const users = await accountsApi.list(jellyfin, signal);
  return {
    users: [{ value: '', label: 'server.libraries.nfo.nobody' }, ...users.map((u) => ({ value: u.Id, text: u.Name ?? u.Id }))],
  };
}

export function LibraryNfoScreen() {
  return (
    <ServerFormScreen title={t('admin.sections.libraryNfo')} subtitle={t('server.libraries.nfo.subtitle')} groups={NFO} source={namedSource('xbmcmetadata')}
      loadOptions={loadUsers} />
  );
}
