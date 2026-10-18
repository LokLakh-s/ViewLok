// A title's page, decided apart from drawing it (src/lib/title.ts): the hero's picture and
// title, its height and the title's size, the one meta line (library and catalogue), the
// primary action, what a catalogue title offers, the details grid and its links, and the
// played-state call (Jellyfin 12.1, PlaystateController: POST / DELETE /UserPlayedItems/{id}).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import type { RequestScope } from '@/lib/jellycrowd/access';
import type { CatalogItem, RequestRecord } from '@/lib/jellycrowd/types';
import { createJellyCrowdClient } from '@/lib/jellycrowd/client';
import { api, similarQuery } from '@/lib/jellyfin/api';
import { createJellyfinClient } from '@/lib/jellyfin/client';
import { titleCalls } from '@/lib/titleCalls';
import type { BaseItem } from '@/lib/jellyfin/types';
import { logoImage, personImage } from '@/lib/jellyfin/urls';
import {
  canMarkPlayed, catalogActions, catalogFacts, catalogInfo, episodeNumber, heroArt, heroHeight, libraryFacts, libraryInfo, libraryLinks, logoBox,
  playAction, seasonCount, streamLanguages, titleSize, type MetaFact,
} from '@/lib/title';

setLang('fr');

const TICKS_PER_MINUTE = 60 * 10_000_000;
const text = (facts: MetaFact[]) => facts.map((f) => (f.kind === 'members' ? `${f.average}/${f.count}` : f.text));

const film: BaseItem = {
  Id: 'movie-dune', Name: 'Dune : Deuxième partie', Type: 'Movie', MediaType: 'Video', IsFolder: false, ProductionYear: 2024,
  RunTimeTicks: 166 * TICKS_PER_MINUTE, OfficialRating: '12', CommunityRating: 8.34, Genres: ['Science-fiction'],
  UserData: { PlaybackPositionTicks: 37_330_000_000, PlayedPercentage: 37.5, Played: false },
  ProviderIds: { Tmdb: '693134', Imdb: 'tt15239678' },
  OriginalTitle: 'Dune: Part Two', PremiereDate: '2024-02-27T00:00:00.0000000Z',
  People: [
    { Id: 'p1', Name: 'Denis Villeneuve', Type: 'Director' }, { Id: 'p2', Name: 'Jon Spaihts', Type: 'Writer' },
    { Id: 'p1', Name: 'Denis Villeneuve', Type: 'Writer' }, { Id: 'p3', Name: 'Zendaya', Type: 'Actor', Role: 'Chani' },
  ],
  Studios: [{ Name: 'Legendary Pictures' }, { Name: 'Warner Bros. Pictures' }],
  MediaSources: [{
    Id: 'movie-dune',
    MediaStreams: [
      { Index: 0, Type: 'Subtitle', Language: 'fre' }, { Index: 1, Type: 'Video', Codec: 'h264' },
      { Index: 2, Type: 'Audio', Language: 'eng' }, { Index: 3, Type: 'Audio', Language: 'fre' }, { Index: 4, Type: 'Audio', Language: 'eng' },
      { Index: 5, Type: 'Subtitle', Language: 'und' }, { Index: 6, Type: 'Subtitle', Language: 'eng' },
    ],
  }],
};

const series: BaseItem = {
  Id: 'series-sev', Name: 'Severance', Type: 'Series', IsFolder: true, ProductionYear: 2022, Status: 'Continuing', OfficialRating: 'TV-MA',
  CommunityRating: 8.7, RunTimeTicks: 55 * TICKS_PER_MINUTE, ImageTags: { Primary: 'p', Logo: 'sev-l' }, ProviderIds: { Tmdb: '95396' },
  People: [{ Id: 'c1', Name: 'Dan Erickson', Type: 'Creator' }],
};

const episode: BaseItem = {
  Id: 'ep-s1e3', Name: 'En perspective', Type: 'Episode', MediaType: 'Video', IsFolder: false, IndexNumber: 3, ParentIndexNumber: 1,
  SeriesId: 'series-sev', RunTimeTicks: 55 * TICKS_PER_MINUTE, ParentLogoItemId: 'series-sev', ParentLogoImageTag: 'sev-l',
  UserData: { PlaybackPositionTicks: 22 * TICKS_PER_MINUTE, PlayedPercentage: 40, Played: false }, ProviderIds: { Tmdb: '1' },
};

// ---- the hero

test('the hero: the backdrop first, else the poster, else a wash; the logo, else the name', () => {
  assert.deepEqual(heroArt({ backdrop: true, poster: true, logo: true }), { art: 'backdrop', title: 'logo' });
  assert.deepEqual(heroArt({ backdrop: false, poster: true, logo: false }), { art: 'poster', title: 'text' });
  assert.deepEqual(heroArt({ backdrop: false, poster: false, logo: true }), { art: 'wash', title: 'logo' });
  assert.deepEqual(heroArt({ backdrop: false, poster: false, logo: false }), { art: 'wash', title: 'text' });
});

test('the hero\'s height: two thirds of a computer\'s window, within the picture\'s 16:9 and 420–760; a phone\'s 16:9', () => {
  assert.equal(heroHeight(1208, 900, true), 612);
  // A narrow wide screen: the picture's own 16:9 limits it, never under 420.
  assert.equal(heroHeight(800, 900, true), 450);
  assert.equal(heroHeight(700, 900, true), 420);
  // A tall window: never over 760.
  assert.equal(heroHeight(2400, 1600, true), 760);
  assert.equal(heroHeight(360, 800, false), 203);
  assert.equal(heroHeight(390, 844, false), 219);
});

test('the title\'s size: long names smaller rather than cut', () => {
  assert.equal(titleSize('Severance', true), 52);
  assert.equal(titleSize('Le Comte de Monte-Cristo', true), 52);
  assert.equal(titleSize('Le Fabuleux Destin d’Amélie Poulain', true), 42);
  assert.equal(titleSize('Dr. Strangelove or: How I Learned to Stop Worrying', true), 34);
  assert.equal(titleSize('Severance', false), 30);
  assert.equal(titleSize('Le Fabuleux Destin d’Amélie Poulain', false), 26);
});

test('a logo keeps its proportions within its box; a picture without size is not used', () => {
  assert.deepEqual(logoBox({ width: 1000, height: 250 }, { width: 460, height: 150 }), { width: 460, height: 115 });
  assert.deepEqual(logoBox({ width: 400, height: 400 }, { width: 460, height: 150 }), { width: 150, height: 150 });
  assert.deepEqual(logoBox({ width: 100, height: 20 }, { width: 460, height: 150 }), { width: 460, height: 92 });
  assert.equal(logoBox({ width: 0, height: 20 }, { width: 460, height: 150 }), null);
});

test('the logo: a film\'s or a series\' own, an episode\'s series\'; none without a tag', () => {
  assert.deepEqual(logoImage(series), { itemId: 'series-sev', type: 'Logo', tag: 'sev-l' });
  assert.deepEqual(logoImage(episode), { itemId: 'series-sev', type: 'Logo', tag: 'sev-l' });
  assert.equal(logoImage(film), null);
  assert.equal(logoImage({ ...episode, ParentLogoImageTag: undefined }), null);
  assert.deepEqual(personImage({ Id: 'p3', PrimaryImageTag: 'pt' }), { itemId: 'p3', type: 'Primary', tag: 'pt' });
  assert.equal(personImage({ Id: 'p3', PrimaryImageTag: null }), null);
});

// ---- the meta line

test('a library title\'s line: year, length, age rating, the public\'s rating, the members\' average', () => {
  const facts = libraryFacts(film, { reviews: { Average: 7.25, Count: 3 } });
  assert.deepEqual(facts.map((f) => f.kind), ['text', 'text', 'badge', 'rating', 'members']);
  assert.deepEqual(text(facts), ['2024', '2 h 46 min', '12', '8,3', '7,3/3']);
  assert.equal(facts[2]!.kind === 'badge' && facts[2]!.label, 'Classification : 12');
  assert.equal(facts[3]!.kind === 'rating' && facts[3]!.label, 'Note du public : 8,3 sur 10');
  assert.equal(facts[4]!.kind === 'members' && facts[4]!.label, 'Note des membres : 7,3 sur 10, 3 avis');
  // Nobody rated it: no average.
  assert.deepEqual(text(libraryFacts(film, { reviews: { Average: 0, Count: 0 } })), ['2024', '2 h 46 min', '12', '8,3']);
});

test('a series\' line: its span and its seasons (not a runtime); an episode\'s: its number first', () => {
  assert.deepEqual(text(libraryFacts(series, { seasons: 3 })), ['depuis 2022', '3 saisons', 'TV-MA', '8,7']);
  assert.deepEqual(text(libraryFacts(series, { seasons: 1 })), ['depuis 2022', '1 saison', 'TV-MA', '8,7']);
  assert.deepEqual(text(libraryFacts(series)), ['depuis 2022', 'TV-MA', '8,7']);
  const ep = libraryFacts(episode);
  assert.deepEqual(text(ep), ['S1 · É3', '55 min']);
  assert.equal(ep[0]!.kind === 'text' && ep[0]!.strong, true);
});

test('a series\' season count: the regular seasons, the specials only when alone', () => {
  assert.equal(seasonCount([{ IndexNumber: 0 }, { IndexNumber: 1 }, { IndexNumber: 2 }]), 2);
  assert.equal(seasonCount([{ IndexNumber: 0 }]), 1);
  assert.equal(seasonCount([]), null);
  assert.equal(seasonCount(null), null);
});

const catalogTitle = (o: Partial<CatalogItem> = {}): CatalogItem => ({
  TmdbId: 1084736, MediaType: 'movie', Title: 'Le Comte de Monte-Cristo', ReleaseDate: '2024-06-28', VoteAverage: 8.2, Available: false,
  Genres: [], Cast: [], Directors: [{ Id: 1, Name: 'Matthieu Delaporte', Character: '' }],
  Writers: [{ Id: 1, Name: 'Matthieu Delaporte', Character: '' }, { Id: 77, Name: 'Alexandre de La Patellière', Character: '' }],
  Runtime: 178, OriginalTitle: 'Le Comte de Monte-Cristo', Requested: false, ...o,
});

test('a catalogue title\'s line: the full date (said as a release), the runtime, TMDB\'s rating, the members\'', () => {
  const facts = catalogFacts(catalogTitle(), 'movie', { reviews: { Average: 7.5, Count: 2 } });
  assert.deepEqual(text(facts), ['28 juin 2024', '2 h 58 min', '8,2', '7,5/2']);
  assert.equal(facts[0]!.kind === 'text' && facts[0]!.label, 'Sortie le 28 juin 2024');
  assert.equal(facts[2]!.kind === 'rating' && facts[2]!.label, 'Note TMDB : 8,2 sur 10');
  // A bare year, no rating.
  assert.deepEqual(text(catalogFacts(catalogTitle({ ReleaseDate: '2024', VoteAverage: 0, Runtime: undefined }), 'movie')), ['2024']);
});

test('a catalogue series\' line: its first air date, its seasons, an episode\'s runtime', () => {
  const facts = catalogFacts(catalogTitle({ MediaType: 'tv', ReleaseDate: '2024-02-27', Runtime: 58 }), 'tv', { seasons: 2 });
  assert.deepEqual(text(facts), ['27 février 2024', '2 saisons', '58 min par épisode', '8,2']);
  assert.equal(facts[0]!.kind === 'text' && facts[0]!.label, 'Première diffusion le 27 février 2024');
});

// ---- the primary action

test('the pill: a film resumes where it was left (with its line), or plays; "Depuis le début" beside a resume', () => {
  const resume = playAction(film, null)!;
  assert.deepEqual(resume, { label: 'Reprendre à 1:02:13', itemId: 'movie-dune', startTicks: 37_330_000_000, progress: 37.5, resumable: true });
  const fresh = playAction({ ...film, UserData: { PlaybackPositionTicks: 0 } }, null)!;
  assert.deepEqual(fresh, { label: 'Lecture', itemId: 'movie-dune', startTicks: 0, progress: null, resumable: false });
  assert.equal(playAction(episode, null)!.label, 'Reprendre à 22:00');
});

test('the pill of a series: its next episode, resumed or played; nothing without one', () => {
  const next = playAction(series, episode)!;
  assert.deepEqual(next, { label: 'Reprendre S1 · É3', itemId: 'ep-s1e3', startTicks: 22 * TICKS_PER_MINUTE, progress: 40, resumable: false });
  const unseen = playAction(series, { ...episode, IndexNumber: 4, UserData: { PlaybackPositionTicks: 0 } })!;
  assert.equal(unseen.label, 'Lecture S1 · É4');
  assert.equal(unseen.progress, null);
  assert.equal(playAction(series, null), null);
  // Not a video (a folder): nothing to play.
  assert.equal(playAction({ Id: 'box', Type: 'BoxSet', IsFolder: true }, null), null);
});

test('"Vu" is offered on a film, an episode, a series; not on a box set', () => {
  assert.equal(canMarkPlayed(film), true);
  assert.equal(canMarkPlayed(episode), true);
  assert.equal(canMarkPlayed(series), true);
  assert.equal(canMarkPlayed({ Id: 'box', Type: 'BoxSet', IsFolder: true }), false);
});

test('the played state: POST /UserPlayedItems/{id} to mark it seen, DELETE to take it back (12.1)', async () => {
  const calls: { method: string; url: string }[] = [];
  const client = createJellyfinClient({
    baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Token="t"',
    fetchFn: (async (url: string, init: RequestInit) => {
      calls.push({ method: String(init.method), url: String(url) });
      return new Response(JSON.stringify({ Played: init.method === 'POST' }), { status: 200 });
    }) as unknown as typeof fetch,
  });
  assert.deepEqual(await api.setPlayed(client, 'movie-dune', true), { Played: true });
  assert.deepEqual(await api.setPlayed(client, 'movie-dune', false), { Played: false });
  assert.deepEqual(calls, [
    { method: 'POST', url: 'https://tv.example/UserPlayedItems/movie-dune' },
    { method: 'DELETE', url: 'https://tv.example/UserPlayedItems/movie-dune' },
  ]);
  assert.deepEqual(similarQuery(16), { limit: 16, fields: ['PrimaryImageAspectRatio'], enableUserData: true });
});

// ---- what a catalogue title offers

const SCOPE: RequestScope = { movies: true, series: true, allowSeries: true, allowSeason: true, allowEpisode: true };
const record = (o: Partial<RequestRecord>): RequestRecord => ({
  Id: 'r', TmdbId: 1084736, MediaType: 'movie', Title: '', Status: 'Pending', RequestedAt: '', ...o,
} as RequestRecord);

test('a film not there: "Demander"; disabled with a full quota; after a request, its state instead', () => {
  const item = catalogTitle();
  assert.deepEqual(catalogActions({ item, mediaType: 'movie', scope: SCOPE, mineForTitle: [], quotaFull: false }),
    { watch: null, request: 'request', requestBlocked: false, status: null, claim: false, typeOff: false });
  assert.equal(catalogActions({ item, mediaType: 'movie', scope: SCOPE, mineForTitle: [], quotaFull: true }).requestBlocked, true);
  const asked = catalogActions({ item, mediaType: 'movie', scope: SCOPE, mineForTitle: [record({ Status: 'Approved' })], quotaFull: false });
  assert.equal(asked.request, null);
  assert.equal(asked.status, 'approved');
  // Refused: it may be asked again.
  assert.equal(catalogActions({ item, mediaType: 'movie', scope: SCOPE, mineForTitle: [record({ Status: 'Denied' })], quotaFull: false }).request, 'request');
});

test('a film there: "Regarder" and "Ajouter à mes médias", no request; a type the server does not offer', () => {
  const item = catalogTitle({ Available: true, JellyfinItemId: 'movie-dune' });
  assert.deepEqual(catalogActions({ item, mediaType: 'movie', scope: SCOPE, mineForTitle: [], quotaFull: false }),
    { watch: 'movie-dune', request: null, requestBlocked: false, status: null, claim: true, typeOff: false });
  const off = catalogActions({ item: catalogTitle(), mediaType: 'movie', scope: { ...SCOPE, movies: false }, mineForTitle: [], quotaFull: false });
  assert.equal(off.request, null);
  assert.equal(off.typeOff, true);
});

test('a series there stays requestable season by season ("Demander des saisons"); never claimed from the catalogue', () => {
  const item = catalogTitle({ MediaType: 'tv', Available: true, JellyfinItemId: 'series-bear' });
  const a = catalogActions({ item, mediaType: 'tv', scope: SCOPE, mineForTitle: [record({ MediaType: 'tv', Status: 'Pending', Season: 3 })], quotaFull: false });
  assert.equal(a.watch, 'series-bear');
  assert.equal(a.request, 'requestSeasons');
  assert.equal(a.status, 'pending');
  assert.equal(a.claim, false);
  // Whole series only, and it is there: nothing more to ask.
  const whole = catalogActions({ item, mediaType: 'tv', scope: { ...SCOPE, allowSeason: false, allowEpisode: false }, mineForTitle: [], quotaFull: false });
  assert.equal(whole.request, null);
});

// ---- the details

test('a library title\'s details: credits, studios, date, length, age rating, original title, languages', () => {
  const info = libraryInfo(film);
  assert.deepEqual(info.map((e) => [e.label, e.text]), [
    ['Réalisation', 'Denis Villeneuve'],
    ['Scénario', 'Jon Spaihts, Denis Villeneuve'],
    ['Studio', 'Legendary Pictures, Warner Bros. Pictures'],
    ['Sortie', '27 février 2024'],
    ['Durée', '2 h 46 min'],
    ['Classification', '12'],
    ['Titre original', 'Dune: Part Two'],
    ['Audio', 'Anglais, Français'],
    ['Sous-titres', 'Français, Anglais'],
  ]);
  assert.deepEqual(libraryInfo(series).map((e) => [e.label, e.text]), [
    ['Création', 'Dan Erickson'], ['Durée d’un épisode', '55 min'], ['Classification', 'TV-MA'],
  ]);
  assert.deepEqual(streamLanguages({ Id: 'x' }, 'Audio'), []);
});

test('a catalogue title\'s details: its credits as people (filmographies), date, runtime; the original title only when it differs', () => {
  const info = catalogInfo(catalogTitle(), 'movie');
  assert.deepEqual(info.map((e) => [e.label, e.text]), [
    ['Réalisation', 'Matthieu Delaporte'], ['Scénario', 'Matthieu Delaporte, Alexandre de La Patellière'], ['Sortie', '28 juin 2024'], ['Durée', '2 h 58 min'],
  ]);
  assert.deepEqual(info[1]!.people, [{ id: 1, name: 'Matthieu Delaporte' }, { id: 77, name: 'Alexandre de La Patellière' }]);
  const tv = catalogInfo(catalogTitle({ MediaType: 'tv', OriginalTitle: 'Shōgun', Title: 'Shogun' }), 'tv');
  assert.deepEqual(tv.map((e) => e.label), ['Création', 'Scénario', 'Première diffusion', 'Durée d’un épisode', 'Titre original']);
});

test('a library title on TMDB and IMDb, by its ids (a film, a series; not an episode)', () => {
  assert.deepEqual(libraryLinks(film), { tmdb: 'https://www.themoviedb.org/movie/693134', imdb: 'https://www.imdb.com/title/tt15239678' });
  assert.deepEqual(libraryLinks(series), { tmdb: 'https://www.themoviedb.org/tv/95396', imdb: null });
  assert.deepEqual(libraryLinks(episode), { tmdb: null, imdb: null });
  assert.deepEqual(libraryLinks({ ...series, ProviderIds: { Tmdb: '113988', Imdb: 'tt13207736', ViewLokShow: '299939' } }),
    { tmdb: 'https://www.themoviedb.org/tv/299939', imdb: null }, 'a series shown as the show it holds');
  assert.deepEqual(libraryLinks({ ...film, ProviderIds: { Tmdb: 'x1', Imdb: 'nope' } }), { tmdb: null, imdb: null });
});

// ---- the page's calls, in one module (lib/titleCalls.ts): what the pages read and send

/** A fake server: each `METHOD /path` answered from the table (a status alone: an empty body); anything else fails the test. */
function fakeServer(table: Record<string, { status: number; body?: unknown } | 'network'>) {
  const seen: string[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    const u = new URL(String(url));
    const key = `${init.method} ${u.pathname}`;
    seen.push(`${key}${u.search}`);
    const answer = table[key];
    if (answer === 'network') throw new TypeError('fetch failed');
    if (!answer) throw new Error(`unexpected ${key}`);
    return new Response(answer.body === undefined ? '' : JSON.stringify(answer.body), { status: answer.status });
  }) as unknown as typeof fetch;
  const calls = titleCalls({
    jellyfin: createJellyfinClient({ baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Token="t"', fetchFn }),
    jellycrowd: createJellyCrowdClient({ baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Token="t"', fetchFn }),
    locale: () => ({ language: 'fr-FR', region: 'FR' }),
  });
  return { calls, seen };
}

test('a library page: the item; a series also its next episode and its seasons, side by side; seasons that fail are said', async () => {
  const one = fakeServer({ 'GET /Items/movie-dune': { status: 200, body: film } });
  assert.deepEqual(await one.calls.libraryPage('movie-dune'), { item: film, nextUp: null, seasons: null });
  assert.deepEqual(one.seen, ['GET /Items/movie-dune']);

  // Nothing watched yet: Jellyfin's next episode (after the one last watched otherwise: test/last-watched.test.ts).
  const show = fakeServer({
    'GET /Items/series-sev': { status: 200, body: series },
    'GET /Items': { status: 200, body: { Items: [] } },
    'GET /Shows/NextUp': { status: 200, body: { Items: [episode] } },
    'GET /Shows/series-sev/Seasons': { status: 200, body: { Items: [{ Id: 's1', IndexNumber: 1 }] } },
  });
  assert.deepEqual(await show.calls.libraryPage('series-sev'), { item: series, nextUp: episode, seasons: [{ Id: 's1', IndexNumber: 1 }] });
  assert.equal(show.seen.length, 4);
  assert.ok(show.seen.some((s) => /^GET \/Shows\/NextUp\?.*seriesId=series-sev/.test(s)));
  assert.ok(show.seen.some((s) => /^GET \/Items\?.*parentId=series-sev.*sortBy=DatePlayed/.test(s)));

  const broken = fakeServer({
    'GET /Items/series-sev': { status: 200, body: series },
    'GET /Items': { status: 500 },
    'GET /Shows/NextUp': { status: 500 },
    'GET /Shows/series-sev/Seasons': { status: 500 },
  });
  assert.deepEqual(await broken.calls.libraryPage('series-sev'), { item: series, nextUp: null, seasons: 'error' });
});

test('similar titles leave the title itself out, and none when the server fails', async () => {
  const ok = fakeServer({ 'GET /Items/movie-dune/Similar': { status: 200, body: { Items: [{ Id: 'movie-dune' }, { Id: 'movie-madmax' }] } } });
  assert.deepEqual(await ok.calls.similar('movie-dune'), [{ Id: 'movie-madmax' }]);
  assert.match(ok.seen[0]!, /limit=16/);
  const ko = fakeServer({ 'GET /Items/movie-dune/Similar': { status: 500 } });
  assert.deepEqual(await ko.calls.similar('movie-dune'), []);
});

test('a claim is said as its outcome: added, owned already (409), too big (422), refused (403), failed', async () => {
  const target = { mediaType: 'tv' as const, tmdbId: 95396, title: 'Severance', season: 2 };
  for (const [answer, outcome] of [
    [{ status: 200, body: {} }, 'added'], [{ status: 409 }, 'already'], [{ status: 422 }, 'tooBig'], [{ status: 403 }, 'forbidden'], ['network', 'failed'],
  ] as const) {
    const { calls, seen } = fakeServer({ 'POST /JellyCrowd/Requests/Claim': answer });
    assert.equal(await calls.claim(target), outcome);
    assert.deepEqual(seen, ['POST /JellyCrowd/Requests/Claim']);
  }
});

test('a review is said as its outcome: posted, reviews turned off meanwhile (403), failed', async () => {
  const review = { mediaType: 'movie' as const, tmdbId: 1084736, title: 'Le Comte de Monte-Cristo', text: ' Superbe. ', rating: 8 };
  assert.equal(await fakeServer({ 'POST /JellyCrowd/Comments': { status: 200, body: {} } }).calls.postReview(review), 'posted');
  assert.equal(await fakeServer({ 'POST /JellyCrowd/Comments': { status: 403 } }).calls.postReview(review), 'off');
  assert.equal(await fakeServer({ 'POST /JellyCrowd/Comments': 'network' }).calls.postReview(review), 'failed');
});

test('the catalogue: a series\' seasons without the specials (none for a film, null when they fail); rows that fail are empty', async () => {
  const { calls, seen } = fakeServer({
    'GET /JellyCrowd/Catalog/Seasons/126308': { status: 200, body: [{ SeasonNumber: 0 }, { SeasonNumber: 1 }, { SeasonNumber: 2 }] },
    'GET /JellyCrowd/Catalog/Related/movie/1084736': { status: 503 },
    'GET /JellyCrowd/Quota/Me': { status: 500 },
  });
  assert.deepEqual(await calls.catalogSeasons('tv', 126308), [{ SeasonNumber: 1 }, { SeasonNumber: 2 }]);
  assert.equal(await calls.catalogSeasons('movie', 1084736), null);
  assert.deepEqual(await calls.related('movie', 1084736), []);
  assert.equal(await calls.quota(), null);
  assert.equal(seen.length, 3);
});

test('an episode\'s number in its season\'s list, in each language', () => {
  assert.equal(episodeNumber({ IndexNumber: 3 }), 'É3');
  assert.equal(episodeNumber({}), null);
  setLang('en');
  assert.equal(episodeNumber({ IndexNumber: 3 }), 'E3');
  assert.deepEqual(text(libraryFacts(series, { seasons: 2 })), ['since 2022', '2 seasons', 'TV-MA', '8.7']);
  setLang('fr');
});
