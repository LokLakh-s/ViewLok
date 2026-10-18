// "Mes médias" in a music app's look: the quota's figures and colours (also the ring around the
// avatar), what a row says, the filter and the order, the poster's sources, and the one
// quota store the screens share. Pure logic.

import { jellyfinUrl } from '@/lib/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { buildMediaTree, keepLabel, type MediaNode, type MediaUsageDto } from '@/lib/jellycrowd/myMedia';
import {
  EXPIRY_SOON_DAYS, expiringCount, expiryLevel, filterCounts, filterNodes, flaggedSeasons, joinLine, leavesAt, nodeOfRequest, nodeSubtitle, ownersText, parseMediaFilter,
  parseMediaSort, quotaCaption, quotaRing, quotaSentence, quotaSummary, quotaTone, seasonSubtitle, shortCountdown, sizeShare, sortNodes,
} from '@/lib/jellycrowd/myMediaView';
import { posterSources } from '@/lib/jellycrowd/poster';
import { createQuotaStore } from '@/lib/jellycrowd/quotaStore';
import type { QuotaInfo } from '@/lib/jellycrowd/types';

setLang('fr');

const NOW = Date.UTC(2026, 9, 1, 12);
const DAY = 86_400_000;
const GiB = 1024 ** 3;
const at = (ms: number) => new Date(ms).toISOString();
/** Text as it reads (the no-break spaces of a line, as plain spaces). */
const plain = (s: string) => s.replace(/ /g, ' ');

const quota = (o: Partial<QuotaInfo> = {}): QuotaInfo => ({
  UsedBytes: Math.round(120.5 * GiB), ReservedBytes: 0, QuotaBytes: 500 * GiB, Unlimited: false, ...o,
});

const media = (o: Partial<MediaUsageDto> & Pick<MediaUsageDto, 'RequestId' | 'Title'>): MediaUsageDto => ({
  MediaType: 'movie', TmdbId: 1, SizeBytes: GiB, OwnerCount: 1, ...o,
});

/** Dune (14 GiB, expires in 12 d), Amélie (4 GiB, deletion under way), The Bear (S1 9.6 GiB in 40 d; S2 two episodes), Mad Max (22 GiB, in 86 d). */
function library(): MediaNode[] {
  return buildMediaTree([
    media({ RequestId: 'dune', Title: 'Dune', TmdbId: 1, SizeBytes: 14 * GiB, OwnerCount: 3, ExpiresAt: at(NOW + 12 * DAY), JellyfinItemId: 'movie-dune' }),
    media({ RequestId: 'amelie', Title: 'Amélie', TmdbId: 2, SizeBytes: 4 * GiB, DeletionRequestedAt: at(NOW - 3_600_000), DeletionAt: at(NOW + 23 * 3_600_000) }),
    media({ RequestId: 'bear-s1', Title: 'The Bear', MediaType: 'tv', TmdbId: 3, Season: 1, SizeBytes: 9.6 * GiB, OwnerCount: 2, ExpiresAt: at(NOW + 40 * DAY) }),
    media({ RequestId: 'bear-s2e1', Title: 'The Bear', MediaType: 'tv', TmdbId: 3, Season: 2, Episode: 1, SizeBytes: 1.2 * GiB }),
    media({ RequestId: 'bear-s2e2', Title: 'The Bear', MediaType: 'tv', TmdbId: 3, Season: 2, Episode: 2, SizeBytes: 1.1 * GiB }),
    media({ RequestId: 'madmax', Title: 'Mad Max', TmdbId: 4, SizeBytes: 22 * GiB, OwnerCount: 2, ExpiresAt: at(NOW + 86 * DAY) }),
  ]);
}
const titles = (nodes: MediaNode[]) => nodes.map((n) => (n.kind === 'title' ? n.item.Title : n.title));

// ---- the quota

test('quotaTone: the accent up to 85 %, amber above, red once the quota is reached', () => {
  assert.equal(quotaTone(0), 'accent');
  assert.equal(quotaTone(0.85), 'accent');
  assert.equal(quotaTone(0.851), 'warn');
  assert.equal(quotaTone(0.999), 'warn');
  assert.equal(quotaTone(1), 'danger');
  assert.equal(quotaTone(1.4), 'danger');
});

test('quotaSummary: the real size used, the share as it reads, room left or beyond, the bar', () => {
  const s = quotaSummary(quota());
  assert.equal(s.percent, 24);
  assert.equal(s.tone, 'accent');
  assert.ok(Math.abs(s.fill - 24.1) < 1e-9);
  assert.equal(s.freeBytes, 500 * GiB - Math.round(120.5 * GiB));
  assert.equal(s.overBytes, 0);
  // Never "100 %" before it is reached; past it, the real share (red).
  assert.equal(quotaSummary(quota({ UsedBytes: 499.9 * GiB })).percent, 99);
  assert.equal(quotaSummary(quota({ UsedBytes: 450 * GiB })).tone, 'warn');
  const full = quotaSummary(quota({ UsedBytes: 500 * GiB }));
  assert.deepEqual([full.percent, full.tone, full.freeBytes, full.fill], [100, 'danger', 0, 100]);
  const over = quotaSummary(quota({ UsedBytes: 520 * GiB }));
  assert.deepEqual([over.percent, over.tone, over.overBytes, over.fill], [104, 'danger', 20 * GiB, 100]);
  // Anything used shows as a sliver; nothing used, an empty bar.
  assert.equal(quotaSummary(quota({ UsedBytes: 1024 })).fill, 1.5);
  assert.equal(quotaSummary(quota({ UsedBytes: 0 })).fill, 0);
  // Unlimited (said so, or no size): no share, no bar.
  for (const q of [quota({ Unlimited: true }), quota({ QuotaBytes: 0 })]) {
    const u = quotaSummary(q);
    assert.deepEqual([u.unlimited, u.percent, u.fill, u.tone, u.quotaBytes], [true, 0, 0, 'accent', 0]);
    assert.equal(u.usedBytes, Math.round(120.5 * GiB));
  }
});

test('quotaSentence and quotaRing: the avatar\'s ring only for a limited quota, with its sentence (fr, en)', () => {
  assert.equal(quotaSentence(quotaSummary(quota())), 'Stockage : 120,5 Gio sur 500 Gio (24 %)');
  assert.equal(quotaSentence(quotaSummary(quota({ Unlimited: true, QuotaBytes: 0 }))), 'Stockage : 120,5 Gio utilisés (quota illimité)');
  const ring = quotaRing(quota({ UsedBytes: 450 * GiB }));
  assert.deepEqual([ring?.tone, ring?.label], ['warn', 'Stockage : 450 Gio sur 500 Gio (90 %)']);
  assert.equal(quotaRing(null), null);
  assert.equal(quotaRing(undefined), null);
  assert.equal(quotaRing(quota({ Unlimited: true })), null);
  setLang('en');
  try {
    assert.equal(quotaSentence(quotaSummary(quota())), 'Storage: 120.5 GiB of 500 GiB (24%)');
    assert.equal(quotaRing(quota({ UsedBytes: 520 * GiB }))?.label, 'Storage: 520 GiB of 500 GiB (104%)');
  } finally {
    setLang('fr');
  }
});

test('sizeShare: a title\'s share of the quota, of what is used when unlimited', () => {
  assert.equal(sizeShare(50 * GiB, quotaSummary(quota())), 10);
  assert.ok(Math.abs(sizeShare(12.05 * GiB, quotaSummary(quota({ Unlimited: true }))) - 10) < 1e-9);
  assert.equal(sizeShare(900 * GiB, quotaSummary(quota())), 100);
  assert.equal(sizeShare(5 * GiB, null), 0);
  assert.equal(sizeShare(0, quotaSummary(quota())), 0);
});

test('quotaCaption: room left (or beyond), how many titles, how many expire within 30 days', () => {
  const nodes = library();
  assert.equal(plain(quotaCaption(quotaSummary(quota()), nodes, NOW)), '379,5 Gio libres · 4 titres · 1 expire dans les 30 jours');
  assert.equal(plain(quotaCaption(quotaSummary(quota({ UsedBytes: 520 * GiB })), nodes, NOW)), '20 Gio au-delà du quota · 4 titres · 1 expire dans les 30 jours');
  assert.equal(plain(quotaCaption(quotaSummary(quota({ Unlimited: true })), nodes, NOW)), '4 titres · 1 expire dans les 30 jours');
  assert.equal(plain(quotaCaption(null, [], NOW)), '0 titre');
  // A deletion under way is not an expiry; a series counts once.
  assert.equal(expiringCount(nodes, NOW), 1);
  assert.equal(expiringCount(nodes, NOW, 45), 2);
  assert.equal(expiringCount(nodes, NOW, 90), 3);
});

// ---- a row

test('expiryLevel and shortCountdown: within two weeks a warning, later a word; days, hours, minutes', () => {
  assert.equal(EXPIRY_SOON_DAYS, 14);
  assert.equal(expiryLevel(NOW + 13 * DAY, NOW), 'soon');
  assert.equal(expiryLevel(NOW + 14 * DAY, NOW), 'later');
  assert.equal(expiryLevel(NOW - DAY, NOW), 'soon');
  assert.equal(expiryLevel(null, NOW), null);
  assert.equal(shortCountdown(NOW + 86 * DAY + 3_600_000, NOW), '86 j');
  assert.equal(shortCountdown(NOW + 5 * 3_600_000 + 60_000, NOW), '5 h');
  assert.equal(shortCountdown(NOW + 12 * 60_000, NOW), '12 min');
  assert.equal(shortCountdown(NOW - 1, NOW), 'moins d’une minute');
  setLang('en');
  try {
    assert.equal(shortCountdown(NOW + 3 * DAY, NOW), '3 d');
  } finally {
    setLang('fr');
  }
});

test('ownersText: a count, never who; French agrees with the noun', () => {
  assert.equal(ownersText(0, 'm'), null);
  assert.equal(ownersText(1, 'f'), 'rien qu’à toi');
  assert.equal(ownersText(2, 'm'), 'partagé avec 1 autre membre');
  assert.equal(ownersText(3, 'f'), 'partagée avec 2 autres membres');
  setLang('en');
  try {
    assert.equal(ownersText(3, 'f'), 'shared with 2 other members');
    assert.equal(ownersText(1, 'm'), 'only yours');
  } finally {
    setLang('fr');
  }
});

test('nodeSubtitle and seasonSubtitle: kind, size on a phone, seasons, owners, a far expiry only', () => {
  const [dune, amelie, bear, madmax] = library();
  assert.equal(plain(nodeSubtitle(dune!, { withSize: false, nowMs: NOW })), 'Film · partagé avec 2 autres membres');
  assert.equal(plain(nodeSubtitle(madmax!, { withSize: true, nowMs: NOW })), '22 Gio · Film · partagé avec 1 autre membre · expire dans 86 j');
  assert.equal(plain(nodeSubtitle(amelie!, { withSize: false, nowMs: NOW })), 'Film · rien qu’à toi');
  assert.equal(plain(nodeSubtitle(bear!, { withSize: false, nowMs: NOW })), 'Série · 2 saisons · partagée avec 1 autre membre · expire dans 40 j');
  const [s1, s2] = (bear as Extract<MediaNode, { kind: 'series' }>).seasons;
  assert.equal(plain(seasonSubtitle(s1!, { withSize: true, nowMs: NOW })), '9,6 Gio · partagée avec 1 autre membre · expire dans 40 j');
  assert.equal(plain(seasonSubtitle(s2!, { withSize: false, nowMs: NOW })), '2 épisodes · rien qu’à toi');
});

test('nodeSubtitle (15/11/2026): a film filed in Documentaires, Humoristes or Courts-métrages reads « Documentaire », « Spectacle », « Court-métrage »', () => {
  const [doc, show, short] = buildMediaTree([
    media({ RequestId: 'd', Title: 'La vente secrète des juifs de Roumanie', MediaType: 'movie', TmdbId: 1815462, Shelf: 'documentary' }),
    media({ RequestId: 's', Title: 'Un spectacle', MediaType: 'movie', TmdbId: 7002, Shelf: 'standup' }),
    media({ RequestId: 'c', Title: 'Un court', MediaType: 'movie', TmdbId: 7003, Shelf: 'short' }),
  ]);
  assert.match(plain(nodeSubtitle(doc!, { withSize: false, nowMs: NOW })), /^Documentaire · /);
  assert.match(plain(nodeSubtitle(show!, { withSize: false, nowMs: NOW })), /^Spectacle · /);
  assert.match(plain(nodeSubtitle(short!, { withSize: false, nowMs: NOW })), /^Court-métrage · /);
});

test('joinLine: wraps between parts only (a figure keeps its unit, no "·" opens a line)', () => {
  assert.equal(joinLine(['14,2 Gio', 'Film', 'expire dans 86 j']), '14,2 Gio · Film · expire dans 86 j');
});

test('leavesAt and flaggedSeasons: a deletion asked for all of it, else the soonest expiry; seasons flagged alone', () => {
  const nodes = buildMediaTree([
    media({ RequestId: 'a-s1', Title: 'A', MediaType: 'tv', TmdbId: 9, Season: 1, DeletionRequestedAt: at(NOW), DeletionAt: at(NOW + DAY) }),
    media({ RequestId: 'a-s2', Title: 'A', MediaType: 'tv', TmdbId: 9, Season: 2, ExpiresAt: at(NOW + 5 * DAY) }),
  ]);
  const series = nodes[0] as Extract<MediaNode, { kind: 'series' }>;
  assert.equal(leavesAt(series.items), NOW + 5 * DAY);
  assert.equal(flaggedSeasons(series), 1);
  assert.equal(leavesAt(series.seasons[0]!.items), NOW + DAY);
  assert.equal(leavesAt([media({ RequestId: 'x', Title: 'X' })]), null);
});

// ---- the list: filter and order (kept in the address)

test('parseMediaFilter / parseMediaSort: anything unknown is the default (all; the largest first)', () => {
  assert.equal(parseMediaFilter('tv'), 'tv');
  assert.equal(parseMediaFilter('movie'), 'movie');
  assert.equal(parseMediaFilter('films'), 'all');
  assert.equal(parseMediaFilter(undefined), 'all');
  assert.equal(parseMediaSort('expiry'), 'expiry');
  assert.equal(parseMediaSort('title'), 'title');
  assert.equal(parseMediaSort('size'), 'size');
  assert.equal(parseMediaSort('nonsense'), 'size');
});

test('filterCounts and filterNodes: films and series apart, with their counts', () => {
  const nodes = library();
  assert.deepEqual(filterCounts(nodes), { all: 4, movie: 3, tv: 1 });
  assert.deepEqual(titles(filterNodes(nodes, 'tv')), ['The Bear']);
  assert.deepEqual(titles(filterNodes(nodes, 'movie')), ['Dune', 'Amélie', 'Mad Max']);
  assert.equal(filterNodes(nodes, 'all').length, 4);
});

test('sortNodes: size (largest first), expiry (what leaves first, none last), title (A to Z); a new list', () => {
  const nodes = library();
  assert.deepEqual(titles(sortNodes(nodes, 'size', 'fr-FR')), ['Mad Max', 'Dune', 'The Bear', 'Amélie']);
  assert.deepEqual(titles(sortNodes(nodes, 'expiry', 'fr-FR')), ['Amélie', 'Dune', 'The Bear', 'Mad Max']);
  assert.deepEqual(titles(sortNodes(nodes, 'title', 'fr-FR')), ['Amélie', 'Dune', 'Mad Max', 'The Bear']);
  assert.deepEqual(titles(nodes), ['Dune', 'Amélie', 'The Bear', 'Mad Max']);
  // Ties: by title; no expiry at all goes last.
  const tie = buildMediaTree([
    media({ RequestId: 'z', Title: 'Zorro', TmdbId: 20, SizeBytes: GiB }),
    media({ RequestId: 'b', Title: 'Bambi', TmdbId: 21, SizeBytes: GiB, ExpiresAt: at(NOW + DAY) }),
    media({ RequestId: 'a', Title: 'Alien', TmdbId: 22, SizeBytes: GiB }),
  ]);
  assert.deepEqual(titles(sortNodes(tie, 'size', 'fr-FR')), ['Alien', 'Bambi', 'Zorro']);
  assert.deepEqual(titles(sortNodes(tie, 'expiry', 'fr-FR')), ['Bambi', 'Alien', 'Zorro']);
});

// ---- the poster

test('posterSources: TMDB first, then the library\'s own picture (Jellyfin Primary), nothing without either', () => {
  assert.deepEqual(posterSources('/abc.jpg', 'movie-dune', 88), [
    'https://image.tmdb.org/t/p/w92/abc.jpg',
    `${jellyfinUrl()}/Items/movie-dune/Images/Primary?maxWidth=120&quality=90`,
  ]);
  assert.deepEqual(posterSources(undefined, 'series bear', 200), [`${jellyfinUrl()}/Items/series%20bear/Images/Primary?maxWidth=240&quality=90`]);
  assert.deepEqual(posterSources('/abc.jpg', null, 300), ['https://image.tmdb.org/t/p/w342/abc.jpg']);
  assert.deepEqual(posterSources(null, undefined, 88), []);
  assert.deepEqual(posterSources('', '', 88), []);
});

// ---- the one quota store

function fakeServer() {
  const calls: { signal: AbortSignal; resolve(q: QuotaInfo): void; reject(e: unknown): void }[] = [];
  // As fetch: an abort rejects.
  const fetchQuota = (signal: AbortSignal) => new Promise<QuotaInfo>((resolve, reject) => {
    calls.push({ signal, resolve, reject });
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  return { calls, fetchQuota };
}
const tick = () => new Promise((r) => setImmediate(r));

test('quota store: one ask per session for every screen, again when stale or after an action', async () => {
  let now = 1_000;
  const server = fakeServer();
  const store = createQuotaStore(server.fetchQuota, () => now);
  let heard = 0;
  store.subscribe(() => { heard++; });

  // The bar, its menu and the page mount together: one ask.
  assert.equal(store.ensure('tok'), true);
  assert.equal(store.ensure('tok', 5_000), false);
  assert.equal(store.ensure('tok', 60_000), false);
  assert.equal(server.calls.length, 1);
  assert.equal(store.read().quota, undefined);
  server.calls[0]!.resolve(quota());
  await tick();
  assert.equal(store.read().quota?.UsedBytes, Math.round(120.5 * GiB));
  assert.ok(heard > 0);

  // Fresh enough: nothing asked; older than a screen wants: asked again.
  now += 3_000;
  assert.equal(store.ensure('tok', 5_000), false);
  now += 3_000;
  assert.equal(store.ensure('tok', 5_000), true);
  assert.equal(server.calls.length, 2);
  server.calls[1]!.resolve(quota({ UsedBytes: 130 * GiB }));
  await tick();
  assert.equal(store.read().quota?.UsedBytes, 130 * GiB);

  // After an action: asked now; what was in flight is dropped.
  const first = store.refresh('tok');
  const second = store.refresh('tok');
  assert.equal(server.calls[2]!.signal.aborted, true);
  server.calls[3]!.resolve(quota({ UsedBytes: 140 * GiB }));
  await Promise.all([first, second]);
  assert.equal(store.read().quota?.UsedBytes, 140 * GiB);
});

test('quota store: a failed refresh keeps the last answer; a failed first ask is null; another session starts afresh', async () => {
  const server = fakeServer();
  const store = createQuotaStore(server.fetchQuota, () => 0);
  store.ensure('a');
  server.calls[0]!.reject(new Error('down'));
  await tick();
  assert.equal(store.read().quota, null);
  // null is an answer: not asked again until a screen wants it fresher.
  assert.equal(store.ensure('a'), false);

  void store.refresh('a');
  server.calls[1]!.resolve(quota());
  await tick();
  void store.refresh('a');
  server.calls[2]!.reject(new Error('down'));
  await tick();
  assert.equal(store.read().quota?.QuotaBytes, 500 * GiB);

  // Another session: nothing of the previous one shows while it is asked.
  assert.equal(store.ensure('b'), true);
  assert.deepEqual([store.read().token, store.read().quota], ['b', undefined]);
});

test('« Garder mes films / séries » (11/12/2026): a time as the member reads it, in weeks under a month, else in days', () => {
  setLang('fr');
  assert.deepEqual([7, 14, 21, 30, 45, 1, 10, 28].map(keepLabel), ['1 semaine', '2 semaines', '3 semaines', '30 jours', '45 jours', '1 jour', '10 jours', '28 jours']);
  setLang('en');
  assert.deepEqual([7, 14, 30, 45].map(keepLabel), ['1 week', '2 weeks', '30 days', '45 days']);
  setLang('fr');
});

test('a notification\'s request (?focus=): the title holding it, a series by any of its seasons or episodes; none: null', () => {
  const nodes = library();
  assert.equal(nodeOfRequest(nodes, 'dune'), 'dune');
  assert.equal(nodeOfRequest(nodes, 'bear-s2e1'), 'tv:3');
  assert.equal(nodeOfRequest(nodes, 'gone'), null);
  assert.equal(nodeOfRequest(nodes, null), null);
});
