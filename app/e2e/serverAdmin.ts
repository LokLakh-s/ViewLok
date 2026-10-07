// Jellyfin 12.1's administration routes, as the server answers an administrator (the dashboard's pages in ViewLok,
// docs/PARITE-TABLEAU-DE-BORD.md): a small server whose state follows what the pages change, and every call recorded
// with its body.

import type { Request, Route } from '@playwright/test';
import { brand } from '../src/brand';
import { MEMBERS } from './jellycrowdAdmin';
import { user } from './fixtures';
import { LIBRARIES } from './jellycrowd-settings-fixtures';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const empty = (route: Route, status = 204) => route.fulfill({ status, headers: CORS });

export interface ServerCall { method: string; path: string; query: URLSearchParams; body: unknown }

const GIB = 1024 ** 3;
const HOUR = 36_000_000_000;
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();

/** The server's configuration, the fields the pages read, and some they do not (they must come back as they were). */
export const serverConfig = () => ({
  ServerName: 'Le salon', UICulture: 'fr', CachePath: null, MetadataPath: '/config/metadata', QuickConnectAvailable: true,
  LibraryScanFanoutConcurrency: 0, ParallelImageEncodingLimit: 0, EnableSlowResponseWarning: true, SlowResponseThresholdMs: 500,
  LogFileRetentionDays: 3, PluginRepositories: [{ Name: 'Jellyfin Stable', Url: 'https://repo.jellyfin.org/files/plugin/manifest.json', Enabled: true }],
  TrickplayOptions: { EnableHwAcceleration: false, EnableHwEncoding: false, EnableKeyFrameOnlyExtraction: false, ScanBehavior: 'NonBlocking', ProcessPriority: 'BelowNormal',
    Interval: 10000, WidthResolutions: [320], TileWidth: 10, TileHeight: 10, Qscale: 4, JpegQuality: 90, ProcessThreads: 1 },
});

const tasks = () => [
  { Id: 'scan', Name: 'Analyser la médiathèque', Category: 'Médiathèque', State: 'Running', CurrentProgressPercentage: 42, Description: 'Analyse les dossiers des médias.',
    Triggers: [{ Type: 'IntervalTrigger', IntervalTicks: 12 * HOUR }], LastExecutionResult: { StartTimeUtc: ago(7300), EndTimeUtc: ago(7200), Status: 'Completed' } },
  { Id: 'chapters', Name: 'Extraire les images des chapitres', Category: 'Médiathèque', State: 'Idle', Description: 'Crée les vignettes des chapitres.',
    Triggers: [{ Type: 'DailyTrigger', TimeOfDayTicks: 2 * HOUR, MaxRuntimeTicks: 4 * HOUR }], LastExecutionResult: { StartTimeUtc: ago(90_000), EndTimeUtc: ago(89_000), Status: 'Failed', ErrorMessage: 'ffmpeg exited with code 1' } },
  { Id: 'logs', Name: 'Nettoyer les journaux', Category: 'Maintenance', State: 'Idle', Description: 'Supprime les vieux journaux.', Triggers: [] },
];

const activity = () => [
  { Id: 9, Name: 'Bob lit Lost sur Salon', ShortOverview: 'Jellyfin Android TV', Type: 'VideoPlayback', ItemId: 'e0e0', Date: ago(120), UserId: MEMBERS.bob, Severity: 'Information' },
  { Id: 8, Name: 'Chloé s’est connectée depuis Firefox', ShortOverview: 'Adresse IP : 10.0.0.2', Type: 'SessionStarted', Date: ago(3600), UserId: MEMBERS.chloe, Severity: 'Information' },
  { Id: 7, Name: 'La tâche Extraire les images des chapitres a échoué', Overview: 'ffmpeg exited with code 1', Type: 'ScheduledTaskFailed', Date: ago(89_000), UserId: '00000000000000000000000000000000', Severity: 'Error' },
  { Id: 6, Name: 'Le plugin TMDb a été mis à jour', Type: 'PluginUpdateInstalled', Date: ago(200_000), UserId: '00000000000000000000000000000000', Severity: 'Warning' },
];

/**
 * The libraries (GET /Library/VirtualFolders): the settings' fixture (e2e/jellycrowd-settings-fixtures.ts, one list for
 * every page), Films with its options as Jellyfin keeps them (fields ViewLok does not show included), Séries being scanned.
 */
const libraries = () => LIBRARIES.map((l) => ({
  ...l, Locations: [...l.Locations], RefreshStatus: 'Idle', LibraryOptions: { Enabled: true, TypeOptions: [] } as Record<string, unknown>,
  ...(l.Name === 'Séries' ? { RefreshStatus: 'Active', RefreshProgress: 37 } : {}),
  ...(l.Name === 'Films' ? { PrimaryImageItemId: l.ItemId, LibraryOptions: {
    Enabled: true, EnablePhotos: true, EnableRealtimeMonitor: true, EnableLUFSScan: false, EnableChapterImageExtraction: false, ExtractChapterImagesDuringLibraryScan: false,
    EnableTrickplayImageExtraction: true, ExtractTrickplayImagesDuringLibraryScan: false, SaveTrickplayWithMedia: false, PathInfos: [{ Path: l.Locations[0] }],
    SaveLocalMetadata: false, EnableInternetProviders: true, EnableAutomaticSeriesGrouping: false, EnableEmbeddedTitles: false, EnableEmbeddedExtrasTitles: false,
    EnableEmbeddedEpisodeInfos: false, AutomaticRefreshIntervalDays: 0, PreferredMetadataLanguage: 'fr', MetadataCountryCode: 'FR', SeasonZeroDisplayName: 'Specials',
    MetadataSavers: ['Nfo'], DisabledLocalMetadataReaders: [], LocalMetadataReaderOrder: ['Nfo'], DisabledSubtitleFetchers: [], SubtitleFetcherOrder: ['Open Subtitles'],
    DisabledMediaSegmentProviders: [], MediaSegmentProviderOrder: ['Chapter Segments Provider', 'Jelly Crowd'], SkipSubtitlesIfEmbeddedSubtitlesPresent: false,
    SkipSubtitlesIfAudioTrackMatches: false, SubtitleDownloadLanguages: ['fre'], RequirePerfectSubtitleMatch: true, SaveSubtitlesWithMedia: true, SaveLyricsWithMedia: false,
    DisabledLyricFetchers: [], LyricFetcherOrder: [], PreferNonstandardArtistsTag: false, UseCustomTagDelimiters: false, CustomTagDelimiters: ['/', '|', ';', '\\'],
    DelimiterWhitelist: [], AutomaticallyAddToCollection: false, AllowEmbeddedSubtitles: 'AllowAll',
    TypeOptions: [{ Type: 'Movie', MetadataFetchers: ['TheMovieDb', 'The Open Movie Database'], MetadataFetcherOrder: ['TheMovieDb', 'The Open Movie Database'],
      ImageFetchers: ['TheMovieDb'], ImageFetcherOrder: ['TheMovieDb', 'The Open Movie Database'], ImageOptions: [{ Type: 'Backdrop', Limit: 3, MinWidth: 1280 }] }],
  } } : {}),
})) as { Name: string; CollectionType?: string; Locations: string[]; ItemId: string; PrimaryImageItemId?: string; RefreshStatus: string; RefreshProgress?: number;
  LibraryOptions: Record<string, unknown> }[];

/** GET /Libraries/AvailableOptions: what this server offers (its plugins), for movies. */
const availableOptions = (type: string) => ({
  MetadataSavers: [{ Name: 'Nfo', DefaultEnabled: false }],
  MetadataReaders: [{ Name: 'Nfo', DefaultEnabled: true }],
  SubtitleFetchers: [{ Name: 'Open Subtitles', DefaultEnabled: true }],
  LyricFetchers: [],
  MediaSegmentProviders: [{ Name: 'Chapter Segments Provider', DefaultEnabled: true }, { Name: 'Jelly Crowd', DefaultEnabled: true }],
  TypeOptions: type === 'movies' || type === '' ? [{
    Type: 'Movie',
    MetadataFetchers: [{ Name: 'TheMovieDb', DefaultEnabled: true }, { Name: 'The Open Movie Database', DefaultEnabled: true }],
    ImageFetchers: [{ Name: 'TheMovieDb', DefaultEnabled: true }, { Name: 'The Open Movie Database', DefaultEnabled: true }],
    SimilarItemProviders: [],
    SupportedImageTypes: ['Primary', 'Backdrop', 'Logo', 'Thumb'],
    DefaultImageOptions: [{ Type: 'Backdrop', Limit: 1, MinWidth: 1280 }],
  }] : [],
});

export function serverAdminMock(isAdmin: boolean) {
  const state = {
    config: serverConfig() as Record<string, unknown>,
    branding: { LoginDisclaimer: 'Serveur privé.', CustomCss: '', SplashscreenEnabled: false, SplashscreenLocation: '/config/splash.png' } as Record<string, unknown>,
    tasks: tasks(),
    devices: [] as { Id: string; Name: string; CustomName?: string | null; AppName: string; AppVersion: string; LastUserName: string; LastUserId: string; DateLastActivity: string; AccessToken: string }[],
    keys: [
      { Id: 1, AccessToken: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', AppName: 'Sonarr', DateCreated: '2026-09-01T10:00:00.0000000Z' }, // gitleaks:allow: made up, for the tests
      { Id: 2, AccessToken: 'ffeeddccbbaa99887766554433221100', AppName: `${brand.name} passerelle`, DateCreated: '2026-10-01T08:00:00.0000000Z' },
    ],
    calls: [] as ServerCall[],
    restarting: 0,
    named: {
      metadata: { UseFileCreationTimeForDateAdded: false },
      xbmcmetadata: { UserId: null, ReleaseDateFormat: 'yyyy-MM-dd', SaveImagePathsInNfo: false, EnablePathSubstitution: true, EnableExtraThumbsDuplication: false },
      // Lecture → Transcodage and Réseau (21/10/2026): the fields the pages show, and some they do not.
      encoding: {
        HardwareAccelerationType: 'none', HardwareDecodingCodecs: ['h264', 'vc1'], EnableHardwareEncoding: true, EncodingThreadCount: -1, EncoderAppPathDisplay: '/usr/lib/jellyfin-ffmpeg/ffmpeg',
        TranscodingTempPath: '/cache/transcodes', FallbackFontPath: '', EnableFallbackFont: false, EnableAudioVbr: false, DownMixAudioBoost: 2, DownMixStereoAlgorithm: 'None',
        MaxMuxingQueueSize: 2048, EnableThrottling: false, ThrottleDelaySeconds: 180, EnableSegmentDeletion: false, SegmentKeepSeconds: 720, TonemappingAlgorithm: 'bt2390',
        TonemappingMode: 'auto', TonemappingRange: 'auto', TonemappingDesat: 0, TonemappingPeak: 100, TonemappingParam: null, H264Crf: 23, H265Crf: 28, EncoderPreset: 'auto',
        DeinterlaceMethod: 'yadif', DeinterlaceDoubleRate: false, EnableSubtitleExtraction: true, AllowHevcEncoding: false, AllowAv1Encoding: false, HlsAudioSeekStrategy: 'TrimCopiedAudio',
        SubtitleExtractionTimeoutMinutes: 30, AllowOnDemandMetadataBasedKeyframeExtractionForExtensions: ['mkv'],
      },
      network: {
        BaseUrl: '', EnableHttps: false, RequireHttps: false, CertificatePath: '', CertificatePassword: '', InternalHttpPort: 8096, InternalHttpsPort: 8920, PublicHttpPort: 8096,
        PublicHttpsPort: 8920, AutoDiscovery: true, EnableUPnP: false, EnableIPv4: true, EnableIPv6: false, EnableRemoteAccess: true, LocalNetworkSubnets: ['192.168.1.0/24'],
        LocalNetworkAddresses: [], KnownProxies: ['10.0.0.1'], IgnoreVirtualInterfaces: true, VirtualInterfaceNames: ['veth'], EnablePublishedServerUriByRequest: false,
        PublishedServerUriBySubnet: [], RemoteIPFilter: [], IsRemoteIPFilterBlacklist: false,
      },
    } as Record<'metadata' | 'xbmcmetadata' | 'encoding' | 'network', Record<string, unknown>>,
    libraries: libraries(),
    // Extensions (21/10/2026): installed, offered by the repository, the repositories; the backups.
    plugins: [
      { Id: 'b8715ed16c4745289ad3f72deb539cd4', Name: 'TMDb', Version: '12.1.0.0', Status: 'Active', HasImage: false, CanUninstall: false, Description: 'Métadonnées de TheMovieDb.' },
      { Id: '4b9ed42f566346bb8f9e7d9c4a2f1a01', Name: 'Open Subtitles', Version: '24.0.0.0', Status: 'Active', HasImage: false, CanUninstall: true, Description: 'Télécharge des sous-titres.' },
      { Id: '2fe79c3407624c8b8c7a5e1b6f0dd123', Name: 'Reports', Version: '19.0.0.0', Status: 'Disabled', HasImage: false, CanUninstall: true },
    ] as { Id: string; Name: string; Version: string; Status: string; HasImage: boolean; CanUninstall: boolean; Description?: string }[],
    packages: [
      { guid: '4b9ed42f566346bb8f9e7d9c4a2f1a01', name: 'Open Subtitles', category: 'Subtitles', owner: 'jellyfin', description: 'Télécharge des sous-titres.', versions: [
        { version: '25.0.0.0', changelog: 'Plus rapide.', timestamp: '2026-10-01T00:00:00Z', repositoryName: 'Jellyfin Stable', repositoryUrl: 'https://repo.jellyfin.org/files/plugin/manifest.json' },
        { version: '24.0.0.0', timestamp: '2026-08-01T00:00:00Z', repositoryName: 'Jellyfin Stable', repositoryUrl: 'https://repo.jellyfin.org/files/plugin/manifest.json' },
      ] },
      { guid: '2fe79c3407624c8b8c7a5e1b6f0dd123', name: 'Reports', category: 'Administration', owner: 'jellyfin', versions: [{ version: '19.0.0.0', repositoryName: 'Jellyfin Stable', repositoryUrl: 'https://repo.jellyfin.org/files/plugin/manifest.json' }] },
      { guid: '9a1b2c3d4e5f60718293a4b5c6d7e8f9', name: 'Ani-Sync', category: 'Anime', owner: 'quelqu’un', description: 'Synchronise avec AniList.', versions: [
        { version: '2.0.0.0', changelog: 'Première version.', repositoryName: 'Tiers', repositoryUrl: 'https://example.org/manifest.json' },
      ] },
    ],
    repositories: [{ Name: 'Jellyfin Stable', Url: 'https://repo.jellyfin.org/files/plugin/manifest.json', Enabled: true }] as { Name: string; Url: string; Enabled: boolean }[],
    backups: [{ ServerVersion: '12.1.0', BackupEngineVersion: '0.2.0', DateCreated: '2026-10-15T03:00:00Z', Path: '/config/data/backups/jellyfin-backup-20261015030000.zip',
      Options: { Metadata: false, Trickplay: false, Subtitles: true, Database: true } }] as { ServerVersion: string; BackupEngineVersion?: string; DateCreated: string; Path: string; Options: Record<string, boolean> }[],
  };
  let devicesFor: string | null = null;
  /** The devices, this one (from the call's header) among them. */
  const devices = (mine: string) => {
    if (devicesFor !== mine) {
      devicesFor = mine;
      state.devices = [
        { Id: mine, Name: 'Firefox', AppName: brand.name, AppVersion: '0.13.0', LastUserName: user.Name ?? 'Alice', LastUserId: user.Id, DateLastActivity: ago(5), AccessToken: 'secret-1' },
        { Id: 'dev-tv', Name: 'SHIELD Android TV', CustomName: 'Salon', AppName: 'Jellyfin Android TV', AppVersion: '0.19.4', LastUserName: 'Bob', LastUserId: MEMBERS.bob, DateLastActivity: ago(120), AccessToken: 'secret-2' },
        { Id: 'dev-phone', Name: 'Pixel 8 (Android)', AppName: brand.name, AppVersion: '0.12.0', LastUserName: 'Chloé', LastUserId: MEMBERS.chloe, DateLastActivity: ago(86_400 * 3), AccessToken: 'secret-3' },
        // Not used for two months: « Supprimer les inactifs » (20/10/2026).
        { Id: 'dev-web', Name: 'Chrome Windows', AppName: 'Jellyfin Web', AppVersion: '10.11.0', LastUserName: 'Chloé', LastUserId: MEMBERS.chloe, DateLastActivity: ago(86_400 * 61), AccessToken: 'secret-4' },
      ];
    }
    return state.devices;
  };

  async function handle(req: Request, url: URL, route: Route, deviceId: string): Promise<boolean> {
    const p = url.pathname;
    const method = req.method();
    const known = /^\/(System\/(Info(\/Storage|\/Public)?|Restart|Shutdown|Configuration(\/\w+)?|ActivityLog\/Entries|Logs(\/Log)?)|Items\/Counts|Library\/Refresh|Library\/VirtualFolders(\/\w+)?|Libraries\/AvailableOptions|Localization\/(Options|Countries)|Environment\/\w+|Sessions(\/[^/]+\/(Message|Playing\/\w+))?|ScheduledTasks(\/Running)?(\/\w+)?(\/Triggers)?|Devices(\/Options)?|Auth\/Keys(\/\w+)?|Branding\/Splashscreen|Plugins(\/[^/]+\/[^/]+(\/(Enable|Disable))?)?|Packages(\/Installed\/[^/]+)?|web\/ConfigurationPages|Repositories|Backup(\/(Create|Restore))?)$/.test(p);
    // GET /Devices?userId= is an account's devices (e2e/jellycrowdAdmin.ts, accountRoute).
    if (!known || (p === '/Devices' && url.searchParams.has('userId'))) return false;
    if (p === '/System/Info/Public') {
      if (state.restarting > 0) { state.restarting--; await route.abort(); return true; }
      await json(route, { ServerName: 'Le salon', Version: '12.1.0' });
      return true;
    }
    if (!isAdmin) { await empty(route, 403); return true; }
    const text = method === 'POST' ? req.postData() : null;
    let body: unknown;
    try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
    state.calls.push({ method, path: p, query: url.searchParams, body });
    const q = url.searchParams;

    if (p === '/System/Info') await json(route, { ServerName: state.config.ServerName, Version: '12.1.0', Id: 'srv', OperatingSystemDisplayName: 'Linux', HasPendingRestart: false });
    else if (p === '/System/Info/Storage') {
      const folder = (path: string, used: number, free: number) => ({ Path: path, UsedSpace: used * GIB, FreeSpace: free * GIB, StorageType: 'ext4' });
      await json(route, { CacheFolder: folder('/cache', 850, 100), ImageCacheFolder: folder('/cache/images', 850, 100), ProgramDataFolder: folder('/config', 120, 380),
        LogFolder: folder('/config/log', 120, 380), InternalMetadataFolder: folder('/config/metadata', 120, 380), TranscodingTempFolder: folder('/cache/transcodes', 850, 100),
        WebFolder: { Path: '/jellyfin/jellyfin-web', UsedSpace: -1 } });
    } else if (p === '/Items/Counts') await json(route, { MovieCount: 1243, SeriesCount: 187, EpisodeCount: 9876, AlbumCount: 12, SongCount: 140, MusicVideoCount: 0, BookCount: 85, BoxSetCount: 41 });
    else if (p === '/System/Restart') { state.restarting = 2; await empty(route); }
    else if (p === '/System/Shutdown' || p === '/Library/Refresh') await empty(route);
    else if (p === '/System/Configuration') {
      if (method === 'POST') { state.config = body as Record<string, unknown>; await empty(route); } else await json(route, state.config);
    } else if (p === '/System/Configuration/branding') {
      if (method === 'POST') { state.branding = body as Record<string, unknown>; await empty(route); } else await json(route, state.branding);
    } else if (/^\/System\/Configuration\/(metadata|xbmcmetadata|encoding|network)$/.test(p)) {
      const key = p.split('/').pop() as 'metadata' | 'xbmcmetadata' | 'encoding' | 'network';
      if (method === 'POST') { state.named[key] = body as Record<string, unknown>; await empty(route); } else await json(route, state.named[key]);
    } else if (p === '/Localization/Countries') {
      await json(route, [{ Name: 'FR', DisplayName: 'France', TwoLetterISORegionName: 'FR' }, { Name: 'BE', DisplayName: 'Belgique', TwoLetterISORegionName: 'BE' }]);
    } else if (p === '/Libraries/AvailableOptions') {
      await json(route, availableOptions(q.get('libraryContentType') ?? ''));
    } else if (p === '/Library/VirtualFolders') {
      if (method === 'GET') await json(route, state.libraries);
      else if (method === 'POST') {
        const name = q.get('name') ?? '';
        state.libraries.push({ Name: name, CollectionType: q.get('collectionType') ?? undefined, Locations: q.getAll('paths').flatMap((x) => x.split(',')),
          ItemId: `lib-${state.libraries.length + 1}`, LibraryOptions: (body as { LibraryOptions: Record<string, unknown> }).LibraryOptions, RefreshStatus: 'Idle' });
        await empty(route);
      } else { state.libraries = state.libraries.filter((l) => l.Name !== q.get('name')); await empty(route); }
    } else if (p === '/Library/VirtualFolders/Name') {
      const lib = state.libraries.find((l) => l.Name === q.get('name'));
      if (lib) lib.Name = q.get('newName') ?? lib.Name;
      await empty(route);
    } else if (p === '/Library/VirtualFolders/Paths') {
      if (method === 'POST') {
        const b = body as { Name: string; PathInfo: { Path: string } };
        state.libraries.find((l) => l.Name === b.Name)?.Locations.push(b.PathInfo.Path);
      } else {
        const lib = state.libraries.find((l) => l.Name === q.get('name'));
        if (lib) lib.Locations = lib.Locations.filter((x) => x !== q.get('path'));
      }
      await empty(route);
    } else if (p === '/Library/VirtualFolders/LibraryOptions') {
      const b = body as { Id: string; LibraryOptions: Record<string, unknown> };
      const lib = state.libraries.find((l) => l.ItemId === b.Id);
      if (lib) lib.LibraryOptions = b.LibraryOptions;
      await empty(route);
    } else if (p === '/Localization/Options') await json(route, [{ Name: 'English', Value: 'en-US' }, { Name: 'Français', Value: 'fr' }]);
    else if (p === '/Environment/DefaultDirectoryBrowser') await json(route, { Path: '/media' });
    else if (p === '/Environment/Drives') await json(route, [{ Name: '/', Path: '/', Type: 'Directory' }]);
    else if (p === '/Environment/ParentPath') { const path = q.get('path') ?? ''; await json(route, path.split('/').slice(0, -1).join('/') || '/'); }
    else if (p === '/Environment/DirectoryContents') {
      const path = (q.get('path') ?? '').replace(/\/$/, '');
      await json(route, ['films', 'series', 'cache'].map((n) => ({ Name: n, Path: `${path}/${n}`, Type: 'Directory' })));
    } else if (p === '/Sessions') {
      await json(route, [
        { Id: 'sess-tv', UserId: MEMBERS.bob, UserName: 'Bob', Client: 'Jellyfin Android TV', ApplicationVersion: '0.19.4', DeviceName: 'Salon', DeviceId: 'dev-tv',
          LastActivityDate: ago(3), SupportsRemoteControl: true, SupportedCommands: ['DisplayMessage'], RemoteEndPoint: '10.0.0.5',
          NowPlayingItem: { Id: 'e0e0', Type: 'Episode', Name: 'Pilote', SeriesName: 'Lost', ParentIndexNumber: 1, IndexNumber: 1, RunTimeTicks: 25_800_000_000 },
          PlayState: { PositionTicks: 7_500_000_000, IsPaused: false, PlayMethod: 'Transcode' },
          TranscodingInfo: { Bitrate: 8_200_000, Container: 'ts', VideoCodec: 'h264', AudioCodec: 'aac', IsVideoDirect: false, IsAudioDirect: false, Width: 1920, Height: 1080,
            HardwareAccelerationType: 'nvenc', TranscodeReasons: ['VideoCodecNotSupported', 'AudioChannelsNotSupported'] } },
        { Id: 'sess-web', UserId: user.Id, UserName: user.Name, Client: brand.name, ApplicationVersion: '0.13.0', DeviceName: 'Firefox', DeviceId: deviceId, LastActivityDate: ago(1) },
        { Id: 'sess-old', UserId: MEMBERS.chloe, UserName: 'Chloé', Client: brand.name, DeviceName: 'Pixel 8', LastActivityDate: ago(900) },
      ]);
    } else if (/^\/Sessions\/[^/]+\/(Message|Playing\/\w+)$/.test(p)) await empty(route);
    else if (p === '/System/ActivityLog/Entries') {
      let items = activity();
      const has = q.get('hasUserId');
      if (has !== null) items = items.filter((e) => (has === 'true') === !/^0+$/.test(e.UserId));
      const min = q.get('minDate');
      if (min) items = items.filter((e) => e.Date >= min);
      const name = q.get('name');
      if (name) items = items.filter((e) => e.Name.toLowerCase().includes(name.toLowerCase()));
      const severity = q.get('severity');
      if (severity) items = items.filter((e) => e.Severity === severity);
      if (q.get('sortOrder') === 'Ascending') items.reverse();
      const start = Number(q.get('startIndex') ?? 0);
      const limit = Number(q.get('limit') ?? 100);
      await json(route, { Items: items.slice(start, start + limit), TotalRecordCount: items.length, StartIndex: start });
    } else if (p === '/ScheduledTasks') await json(route, state.tasks);
    else if (/^\/ScheduledTasks\/Running\/\w+$/.test(p)) {
      const task = state.tasks.find((x) => x.Id === p.split('/').pop());
      if (task) task.State = method === 'DELETE' ? 'Idle' : 'Running';
      await empty(route);
    } else if (/^\/ScheduledTasks\/\w+\/Triggers$/.test(p)) {
      const task = state.tasks.find((x) => x.Id === p.split('/')[2]);
      if (task) task.Triggers = body as typeof task.Triggers;
      await empty(route);
    } else if (/^\/ScheduledTasks\/\w+$/.test(p)) {
      const task = state.tasks.find((x) => x.Id === p.split('/').pop());
      await (task ? json(route, task) : empty(route, 404));
    } else if (p === '/Devices') {
      const list = devices(deviceId);
      if (method === 'DELETE') { state.devices = list.filter((d) => d.Id !== q.get('id')); await empty(route); } else await json(route, { Items: list, TotalRecordCount: list.length });
    } else if (p === '/Devices/Options') {
      const d = devices(deviceId).find((x) => x.Id === q.get('id'));
      if (d) d.CustomName = (body as { CustomName?: string }).CustomName || null;
      await empty(route);
    } else if (p === '/Auth/Keys') {
      if (method === 'POST') { state.keys.push({ Id: 3, AccessToken: '0123456789abcdef0123456789abcdef', AppName: q.get('app') ?? '', DateCreated: new Date().toISOString() }); await empty(route); } // gitleaks:allow: made up, for the tests
      else await json(route, { Items: state.keys, TotalRecordCount: state.keys.length });
    } else if (/^\/Auth\/Keys\/\w+$/.test(p)) { state.keys = state.keys.filter((k) => k.AccessToken !== p.split('/').pop()); await empty(route); }
    else if (p === '/System/Logs') {
      await json(route, [
        { Name: 'log_20261009.log', DateModified: ago(86_400), Size: 812_345 },
        { Name: 'log_20261010.log', DateModified: ago(30), Size: 123_456 },
      ]);
    } else if (p === '/System/Logs/Log') {
      await route.fulfill({ status: 200, contentType: 'text/plain', headers: CORS,
        body: `[2026-10-10 12:00:00.000 +02:00] [INF] Jellyfin version: 12.1.0\n[2026-10-10 12:00:01.000 +02:00] [WRN] Slow HTTP Response from ${q.get('name')} to 10.0.0.2 in 0:00:01.2 with Status Code 200\n` });
    } else if (p === '/Plugins') await json(route, state.plugins);
    else if (p === '/Packages') await json(route, state.packages);
    else if (p === '/web/ConfigurationPages') await json(route, [{ Name: 'OpenSubtitles', PluginId: '4b9ed42f566346bb8f9e7d9c4a2f1a01', EnableInMainMenu: false }]);
    else if (/^\/Packages\/Installed\/[^/]+$/.test(p)) {
      const guid = q.get('assemblyGuid');
      const installed = state.plugins.find((x) => x.Id === guid);
      const name = decodeURIComponent(p.split('/').pop()!);
      if (installed) installed.Status = 'Restart';
      else state.plugins.push({ Id: guid ?? '', Name: name, Version: q.get('version') ?? '', Status: 'Restart', HasImage: false, CanUninstall: true });
      await empty(route);
    } else if (/^\/Plugins\/[^/]+\/[^/]+\/(Enable|Disable)$/.test(p)) {
      const [, , id, , action] = p.split('/');
      const plugin = state.plugins.find((x) => x.Id === id);
      if (plugin) plugin.Status = action === 'Enable' ? 'Active' : 'Disabled';
      await empty(route);
    } else if (/^\/Plugins\/[^/]+\/[^/]+$/.test(p) && method === 'DELETE') {
      const plugin = state.plugins.find((x) => x.Id === p.split('/')[2]);
      if (plugin) plugin.Status = 'Deleted';
      await empty(route);
    } else if (p === '/Repositories') {
      if (method === 'POST') { state.repositories = body as typeof state.repositories; await empty(route); } else await json(route, state.repositories);
    } else if (p === '/Backup') await json(route, state.backups);
    else if (p === '/Backup/Create') {
      const made = { ServerVersion: '12.1.0', DateCreated: '2026-10-21T04:00:00Z', Path: '/config/data/backups/jellyfin-backup-20261021040000.zip', Options: body as Record<string, boolean> };
      state.backups.push(made);
      await json(route, made);
    } else if (p === '/Backup/Restore') { state.restarting = 2; await empty(route); }
    else if (p === '/Branding/Splashscreen') {
      if (method === 'GET') await route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: CORS, body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="#0b3"/></svg>' });
      else await empty(route);
    } else return false;
    return true;
  }

  return { handle, state };
}
