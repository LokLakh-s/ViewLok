// What ViewLok 0.5.0 lacked against JellyCrowd 1.5.0.0 (docs/inventaire-jellycrowd/): the
// reason of a blocked request and the line of a scheduled one [A-106, A-107], the reserved
// footprint an administrator sees on their own gauge [A-101, C22], no adaptive quota's
// tier any more [H8], and the admin's links of the navigation [H21]. Pure logic.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import enAdmin from '@/i18n/en/admin';
import enParity from '@/i18n/en/parity';
import frAdmin from '@/i18n/fr/admin';
import frParity from '@/i18n/fr/parity';
import { drawerIcon, drawerLinks, type BrandingDto, type DrawerLink } from '@/lib/jellycrowd/branding';
import { reservedPart } from '@/lib/jellycrowd/quota';
import { buildRequestRows, scheduledLine } from '@/lib/jellycrowd/requests';
import type { QuotaInfo, RequestRecord } from '@/lib/jellycrowd/types';

setLang('fr');

const NOW = Date.UTC(2026, 9, 1, 12);
const DAY = 86_400_000;
const GiB = 1024 ** 3;
const iso = (ms: number) => new Date(ms).toISOString();

const req = (o: Partial<RequestRecord> = {}): RequestRecord => ({
  Id: 'r1', UserId: 'u', TmdbId: 603, MediaType: 'movie', Title: 'Matrix', PresentEpisodes: 0, Status: 'Pending', HeldForQuota: false,
  RequestedAt: iso(NOW - 2 * DAY), ...o,
});

const quota = (o: Partial<QuotaInfo> = {}): QuotaInfo => ({
  UsedBytes: 100 * GiB, ReservedBytes: 0, QuotaBytes: 500 * GiB, Unlimited: false, ...o,
});

// ---- "Mes demandes" [A-106, A-107]

test('a blocked row carries the server’s reason (DispatchError); not before the 10 minutes, nor once it is gone', () => {
  const blocked = req({ Id: 'b', Status: 'Approved', DispatchError: 'Radarr: movie not found', DispatchAttemptedAt: iso(NOW - 2 * 3_600_000) });
  const fresh = req({ Id: 'f', Status: 'Approved', DispatchError: 'Radarr: timeout', DispatchAttemptedAt: iso(NOW - 60_000) });
  const fine = req({ Id: 'ok', Status: 'Approved' });
  const rows = buildRequestRows([blocked, fresh, fine], [], NOW);
  const byId = (id: string) => rows.find((r) => r.key === id)!;
  assert.equal(byId('b').blocked, true);
  assert.equal(byId('b').blockedReason, 'Radarr: movie not found');
  assert.equal(byId('f').blocked, false);
  assert.equal(byId('f').blockedReason, null);
  assert.equal(byId('ok').blockedReason, null);
});

test('a season’s row takes the reason of its blocked episode', () => {
  const ep = (n: number, o: Partial<RequestRecord> = {}) => req({ Id: `e${n}`, MediaType: 'tv', TmdbId: 94605, Title: 'Arcane', Season: 2, Episode: n, ...o });
  const [row] = buildRequestRows([ep(1, { Status: 'Available' }), ep(2, { Status: 'Approved', DispatchError: 'Sonarr: no release', DispatchAttemptedAt: iso(NOW - DAY) })], [], NOW);
  assert.equal(row!.grouped, true);
  assert.equal(row!.blockedReason, 'Sonarr: no release');
});

test('scheduledLine: a request waiting for a later date says its release and its next attempt (Web/requests.js)', () => {
  const later = iso(NOW + 40 * DAY);
  const [withRelease] = buildRequestRows([req({ Status: 'Approved', DesiredAt: later, ReleaseDate: '2026-11-10' })], [], NOW);
  assert.deepEqual(scheduledLine(withRelease!), { release: '2026-11-10', nextAttempt: later });
  // No release date from TMDB: the next attempt alone.
  const [noRelease] = buildRequestRows([req({ Status: 'Pending', DesiredAt: later })], [], NOW);
  assert.deepEqual(scheduledLine(noRelease!), { release: null, nextAttempt: later });
  // Not scheduled: now, past, denied, available, being deleted.
  for (const o of [{ DesiredAt: iso(NOW - DAY) }, { Status: 'Denied' as const, DesiredAt: later }, { Status: 'Available' as const, DesiredAt: later },
    { DesiredAt: later, DeletionRequestedAt: iso(NOW) }, {}]) {
    const [row] = buildRequestRows([req(o)], [], NOW);
    assert.equal(scheduledLine(row!), null, JSON.stringify(o));
  }
});

test('scheduledLine: never on a season’s row (it says its next episode instead)', () => {
  const later = iso(NOW + 5 * DAY);
  const ep = (n: number, o: Partial<RequestRecord> = {}) => req({ Id: `e${n}`, MediaType: 'tv', TmdbId: 94605, Title: 'Arcane', Season: 2, Episode: n, ...o });
  const [row] = buildRequestRows([ep(1), ep(2, { DesiredAt: later, ReleaseDate: '2026-10-06' })], [], NOW);
  assert.equal(row!.grouped, true);
  assert.equal(scheduledLine(row!), null);
});

// ---- the reserved footprint [A-101, C22]

test('reservedPart: nothing reserved (a member always gets 0 from the server): nothing to draw or say', () => {
  assert.equal(reservedPart(quota(), 20), null);
  assert.equal(reservedPart(quota({ ReservedBytes: -5 }), 20), null);
  assert.equal(reservedPart(null, 0), null);
});

test('reservedPart: drawn after the used part, the two within 100 %', () => {
  assert.deepEqual(reservedPart(quota({ ReservedBytes: 50 * GiB }), 20), { bytes: 50 * GiB, fill: 10 });
  // A full bar never spills.
  assert.deepEqual(reservedPart(quota({ ReservedBytes: 300 * GiB }), 80), { bytes: 300 * GiB, fill: 20 });
  assert.deepEqual(reservedPart(quota({ ReservedBytes: 300 * GiB }), 100), { bytes: 300 * GiB, fill: 0 });
  // A sliver as soon as anything is reserved.
  assert.equal(reservedPart(quota({ ReservedBytes: 1024 }), 20)!.fill, 1.5);
});

test('reservedPart: an unlimited quota has no bar, but what is reserved is still said', () => {
  assert.deepEqual(reservedPart(quota({ Unlimited: true, QuotaBytes: 0, ReservedBytes: 12 * GiB }), 0), { bytes: 12 * GiB, fill: 0 });
});

// ---- the adaptive quota's tier [H8]: gone with the adaptive quota (09/12/2026).

test('no words left for a quota tier', () => {
  for (const words of [frParity.quota, enParity.quota, frAdmin.quotas, enAdmin.quotas]) {
    assert.equal('tier' in words || 'tierHint' in words, false);
  }
});

// ---- the admin's links of the navigation [H21]

const link = (o: Partial<DrawerLink> = {}): DrawerLink => ({ Name: 'Wiki', Url: 'https://wiki.example.org/', Icon: 'menu_book', NewTab: true, ...o });
const branding = (o: Partial<BrandingDto> = {}): Partial<BrandingDto> => ({ Enabled: true, DrawerLinks: [link()], ...o });

test('drawerLinks: whatever jellyfin-web\'s theme switch says (it is not ViewLok\'s since 02/10/2026)', () => {
  assert.deepEqual(drawerLinks(branding({ Enabled: false })), [{ name: 'Wiki', href: 'https://wiki.example.org/', icon: 'book-outline', newTab: true }]);
  assert.deepEqual(drawerLinks(null), []);
  assert.deepEqual(drawerLinks({ Enabled: true }), []);
  assert.deepEqual(drawerLinks(branding()), [{ name: 'Wiki', href: 'https://wiki.example.org/', icon: 'book-outline', newTab: true }]);
});

test('drawerLinks: in the admin’s order; no name, or an address other than http(s), is left out', () => {
  const links = drawerLinks(branding({
    DrawerLinks: [
      link({ Name: 'Statut', Url: 'https://status.example.org', Icon: 'dns', NewTab: false }),
      link({ Name: '', Url: 'https://nameless.example.org' }),
      link({ Name: 'Accueil Jellyfin', Url: '#/home' }),
      link({ Name: 'Piège', Url: 'javascript:alert(1)' }),
      link({ Name: 'Relatif', Url: '/web/index.html' }),
      link({ Name: '  Demandes  ', Url: 'http://requests.example.org/path?x=1', Icon: '' }),
    ],
  }));
  assert.deepEqual(links, [
    { name: 'Statut', href: 'https://status.example.org/', icon: 'server-outline', newTab: false },
    { name: 'Demandes', href: 'http://requests.example.org/path?x=1', icon: 'link-outline', newTab: true },
  ]);
});

test('drawerIcon: the Material names an admin types, their nearest Ionicon; anything else, a link', () => {
  assert.equal(drawerIcon('movie'), 'film-outline');
  assert.equal(drawerIcon('LIVE_TV'), 'tv-outline');
  assert.equal(drawerIcon(' help '), 'help-circle-outline');
  assert.equal(drawerIcon('discord'), 'logo-discord');
  assert.equal(drawerIcon('rocket_launch'), 'link-outline');
  assert.equal(drawerIcon(''), 'link-outline');
  assert.equal(drawerIcon(undefined), 'link-outline');
});
