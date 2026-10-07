// The pictures of the members' guide (ui/guide/), taken from the app itself with the tests' made-up library: each
// one cropped to what its section talks about, in the dark and the light theme, with the place of each numbered mark.
// Runs only when asked (GUIDE_SHOTS=1, `npm run guide:shots`, with the bricks' own of private/): e2e/screenshots/guide/
// <id>-<theme>.png and .json, made into assets/guide/*.webp and src/lib/guideShots.ts by scripts/guide-assets.py.

import { expect } from '@playwright/test';
import { brand } from '../src/brand';
import { capture, main, member, nav, open, PHONE, ready, screen, top } from './guide-captures';
import { feedbackWritten, providerSignsIn } from './installed';
import { test } from './harness';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { kidsMock } from './kids-mocks';

test.use({ deviceScaleFactor: 2 });
test.skip(!process.env.GUIDE_SHOTS, 'GUIDE_SHOTS not given');

for (const theme of ['dark', 'light'] as const) {
  test.describe(theme, () => {
    test.beforeEach(({ page }) => ready(page));

    test(`start, ${theme}`, async ({ page, mock }) => {
      await mock(member(theme, {}, { member: { notifications: mx.notifications() } }));
      await open(page, '/');
      await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
      const account = page.getByRole('button', { name: /^Ton compte \(Alice\)/ });
      const bell = page.getByRole('button', { name: /^Notifications/ });
      await capture(page, theme, 'home', screen(page), [
        nav(page).getByRole('link', { name: 'Accueil' }).locator('..').locator('..'),
        page.getByRole('heading', { name: 'Reprendre' }),
        page.getByRole('link', { name: /^Stockage/ }),
        account,
        bell,
      ], { pad: 0 });

      await bell.click();
      const panel = page.getByRole('dialog', { name: 'Notifications' });
      await expect(panel.getByText('« Le Comte de Monte-Cristo » est désormais disponible dans la bibliothèque.')).toBeVisible();
      await capture(page, theme, 'bell', panel, [], { mouse: null });
      await page.keyboard.press('Escape');

      await account.click();
      const menu = page.getByRole('menu').first();
      await expect(menu.getByRole('menuitem', { name: 'Guide' })).toBeVisible();
      await capture(page, theme, 'account-menu', menu, [
        menu.getByRole('menuitem', { name: 'Changer ma photo' }),
        // Written in the app by a brick (the core's texts have no mark for it); else only an administrator's link shows it.
        ...(feedbackWritten ? [menu.getByRole('menuitem', { name: 'Donner mon avis' })] : []),
        menu.getByRole('menuitem', { name: 'Guide' }),
        ...(feedbackWritten ? [] : [menu.getByRole('menuitem', { name: 'Signaler un problème' })]),
        [menu.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}` }), ...(providerSignsIn ? [menu.getByRole('menuitem', { name: 'Se déconnecter partout' })] : [])],
      ], { mouse: null });
      await page.keyboard.press('Escape');

      await page.setViewportSize(PHONE);
      await expect(nav(page).getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
      await capture(page, theme, 'home-phone', screen(page), [
        page.getByRole('button', { name: /^Ton compte \(Alice\)/ }),
        page.getByRole('button', { name: /^Notifications/ }),
        nav(page).getByRole('link', { name: 'Accueil' }).locator('..'),
        nav(page).getByRole('button', { name: 'Menu', exact: true }),
      ], { pad: 0, mouse: null });
    });

    test(`watch, ${theme}`, async ({ page, mock }) => {
      await mock(member(theme, { canDownload: true, downloadTicket: { left: 5 } }));
      await open(page, '/library/lib-films');
      await expect(page.getByRole('button', { name: /^Trier/ }).first()).toBeVisible();
      await capture(page, theme, 'library', await top(page, 560), [
        page.getByRole('button', { name: /^Trier/ }).first(),
        page.getByRole('button', { name: /^Filtres/ }).first(),
        page.getByRole('button', { name: /Sélectionner/ }).first(),
      ], { pad: 0 });

      await open(page, '/item/movie-dune');
      const play = page.getByRole('button', { name: /^Reprendre/ }).first();
      await expect(play).toBeVisible();
      const heading = page.getByRole('heading', { name: 'Dune : Deuxième partie' }).first();
      const more = page.getByRole('button', { name: /^Plus d’actions pour/ });
      await capture(page, theme, 'title', [heading, play, more], [
        play,
        [page.getByRole('button', { name: 'Depuis le début' }), page.getByRole('button', { name: 'Marquer comme vu' })],
        page.getByRole('button', { name: /^J’aime « / }),
        page.getByRole('button', { name: 'Ajouter à mes médias' }),
        [page.getByRole('button', { name: /ensemble$/ }), page.getByRole('button', { name: /^Recommander/ })],
        page.getByRole('button', { name: /^Télécharger/ }),
        more,
      ], { pad: 36 });

      await open(page, '/item/series-severance');
      await page.setViewportSize({ width: 1440, height: 1400 });
      const episodes = page.getByRole('region', { name: 'Épisodes' });
      await expect(episodes.getByRole('listitem')).toHaveCount(4);
      await capture(page, theme, 'series', [episodes.getByRole('tablist'), episodes.getByText('Résumé de l’épisode 3 de la saison 1.'), episodes.getByRole('button', { name: 'Lire 3. En perspective' })], [
        episodes.getByRole('tablist'),
        episodes.getByRole('button', { name: 'Lire 3. En perspective' }),
        episodes.getByRole('link', { name: 'Détails de 3. En perspective' }),
      ], { pad: 16 });

      // The player, smaller than a screen so its bar reads in the guide.
      await page.setViewportSize({ width: 960, height: 540 });
      await open(page, '/item/movie-madmax');
      await page.getByRole('button', { name: 'Lecture' }).click();
      await expect(page).toHaveURL(/\/player\/movie-madmax$/);
      const player = page.getByRole('region', { name: 'Lecteur vidéo' });
      await expect.poll(() => page.evaluate(() => { const v = document.querySelector('video'); return v && !v.paused ? v.currentTime : -1; }), { timeout: 15_000 }).toBeGreaterThan(0.2);
      await page.locator('video').last().evaluate((v: HTMLVideoElement) => v.pause());
      await page.mouse.move(480, 300);
      const bar = player.getByRole('button', { name: 'Plein écran' });
      await expect(bar).toBeVisible();
      await capture(page, theme, 'player', { x: 0, y: 380, width: 960, height: 160 }, [
        [player.getByRole('button', { name: /^Reculer/ }).first(), player.getByRole('button', { name: /^Avancer/ }).first()],
        player.getByRole('button', { name: 'Sous-titres' }),
        player.getByRole('button', { name: 'Audio' }),
        player.getByRole('button', { name: 'Réglages' }),
        bar,
      ], { pad: 0, mouse: null });
      // Taller, for the whole menu.
      await page.setViewportSize({ width: 960, height: 860 });
      await page.mouse.move(480, 300);
      await player.getByRole('button', { name: 'Sous-titres' }).click();
      const subs = page.getByRole('menu', { name: 'Sous-titres' });
      await subs.getByRole('menuitemradio', { name: /Français SRT/ }).click();
      if (!await subs.isVisible()) await player.getByRole('button', { name: 'Sous-titres' }).click();
      await expect(subs.getByRole('group', { name: 'Apparence des sous-titres' })).toBeVisible();
      await capture(page, theme, 'player-subtitles', subs, [
        subs.getByRole('menuitemradio', { name: /Français SRT/ }),
        subs.getByRole('menuitem', { name: /Rechercher des sous-titres/ }),
        subs.getByRole('group', { name: 'Apparence des sous-titres' }),
        subs.getByRole('group', { name: /^Décalage/ }),
      ], { mouse: null });
    });

    test(`request, ${theme}`, async ({ page, mock }) => {
      const { mine, statuses } = fx.everyStatus();
      await mock(member(theme, {}, { mine, statuses }));
      await open(page, '/discover');
      const trending = page.getByRole('region', { name: 'Tendances de la semaine' });
      await expect(trending.getByRole('link').first()).toBeVisible();
      await capture(page, theme, 'discover', await top(page, 640), [
        trending.getByRole('link', { name: /^Dune : Deuxième partie, .*Disponible/ }),
        trending.getByRole('link', { name: /^Le Comte de Monte-Cristo, .*À demander/ }),
      ], { pad: 0 });

      await open(page, '/search');
      await expect(page.getByRole('button', { name: /^Filtres/ }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await capture(page, theme, 'search', await top(page, 560), [
        [page.getByRole('radio', { name: `Sur ${brand.name}` }), page.getByRole('radio', { name: 'Tout le catalogue' })],
        page.getByRole('searchbox').first(),
        page.getByRole('button', { name: /^Filtres/ }).first(),
        page.getByRole('button', { name: /^Garder ces filtres/ }).first(),
      ], { pad: 0 });

      await open(page, '/discover/tv/126308');
      await page.getByRole('button', { name: /Demander$/ }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Demander « Shōgun »' });
      await dialog.getByRole('button', { name: 'Épisodes · Saison 2' }).click();
      await expect(dialog.getByText('É3 · Épisode 3')).toBeVisible();
      await capture(page, theme, 'request', [dialog.getByRole('heading', { name: 'Demander « Shōgun »' }), dialog.getByText(/^Le temps qu’elle arrive/), dialog.getByRole('button', { name: 'Fermer', exact: true }).last()], [
        dialog.locator('input').first(),
        dialog.getByRole('button', { name: 'Demander la série entière' }),
        dialog.getByRole('button', { name: /Demander la saison/ }).first(),
        dialog.getByRole('button', { name: 'Épisodes · Saison 2' }),
      ], { pad: 28, mouse: null });
      await page.keyboard.press('Escape');

      // « En cours » of « Mes médias » (« Mes demandes » joined it on 22/10/2026).
      await open(page, '/my-media');
      const list = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' });
      await expect(list.getByRole('listitem').first()).toBeVisible();
      // The section's first two rows of cards.
      const cards = await list.getByRole('listitem').count();
      const firstRows = Array.from({ length: Math.min(4, cards) }, (_, i) => list.getByRole('listitem').nth(i));
      // Below the library since 26/10/2026: brought to the top of the window first.
      await page.getByRole('heading', { name: 'Pas encore arrivées' }).evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
      await capture(page, theme, 'requests', [page.getByRole('heading', { name: 'Pas encore arrivées' }), ...firstRows], [], { pad: 12 });

      await open(page, '/');
      await capture(page, theme, 'quota', [page.getByRole('link', { name: /^Stockage/ }), page.getByRole('button', { name: /^Ton compte \(Alice\)/ })], [], { pad: 8 });
    });

    test(`mine, ${theme}`, async ({ page, mock }) => {
      await mock(member(theme, { likes: [
        { TmdbId: fx.arcane.TmdbId, MediaType: 'tv', Title: fx.arcane.Title, PosterPath: '/arcane.jpg', AddedAt: '2026-10-15T19:00:00.000Z' },
        { TmdbId: fx.gladiator.TmdbId, MediaType: 'movie', Title: fx.gladiator.Title, AddedAt: '2026-10-14T19:00:00.000Z' },
        { TmdbId: fx.dune.TmdbId, MediaType: 'movie', Title: fx.dune.Title, ItemId: 'movie-dune' },
      ] }, { member: { watchlist: [mx.watchEntry(fx.arcane, 3), mx.watchEntry(fx.monteCristo, 5)] } }));
      await open(page, '/my-media');
      const keep = page.getByRole('button', { name: /^Réglages : / });
      await expect(keep).toBeVisible();
      // The library first since 26/10/2026: down to its first row.
      await capture(page, theme, 'my-media', await top(page, 860), [
        page.getByRole('navigation', { name: 'Mes médias' }).getByRole('link', { name: 'J’aime' }),
        keep,
        page.getByRole('list', { name: 'Tes médias' }).getByRole('button', { name: /^Demander la suppression · / }).first(),
      ], { pad: 0 });

      await open(page, '/liked');
      await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name}` }).getByRole('link').first()).toBeVisible();
      await capture(page, theme, 'liked', await top(page, 560), [], { pad: 0 });

      await open(page, '/watchlist');
      await expect(page.getByRole('heading', { name: 'À voir' }).first()).toBeVisible();
      await capture(page, theme, 'watchlist', await top(page, 460), [], { pad: 0 });

      await open(page, '/calendar');
      await expect(page.getByRole('heading', { name: 'Calendrier des sorties' })).toBeVisible();
      await capture(page, theme, 'calendar', await top(page, 700), [], { pad: 0 });

      await open(page, '/activity');
      await expect(page.getByText('46 h', { exact: true })).toBeVisible();
      await capture(page, theme, 'activity', await top(page, 640), [], { pad: 0 });
    });

    test(`settings, ${theme}`, async ({ page, mock }) => {
      await mock(member(theme));
      await open(page, '/settings');
      await expect(page.getByRole('group', { name: 'Apparence' })).toBeVisible();
      await capture(page, theme, 'settings', await top(page, 900), [
        page.getByRole('main').getByText('Alice', { exact: true }).locator('..').locator('..'),
        page.getByRole('group', { name: 'Apparence' }),
        page.getByRole('group', { name: 'Lecture' }),
        page.getByRole('group', { name: 'Compte' }),
        page.getByRole('group', { name: 'Applis' }),
      ], { pad: 0 });
      const pages: [string, string, string, number][] = [
        ['theme', '/settings/theme', 'Thème', 620],
        ['language', '/settings/language', 'Langue', 460],
        ['home-layout', '/home-layout', 'Personnaliser l’accueil', 620],
        ['display', '/settings/display', 'Affichage', 520],
        ['playback', '/settings/playback', 'Lecture', 700],
        ['subtitles', '/settings/subtitles', 'Sous-titres', 760],
        ['device-playback', '/settings/device-playback', 'Lecture sur cet appareil', 620],
        ['viewing', '/settings/viewing', 'Visionnage', 700],
        ['notifications', '/settings/notifications', 'Notifications', 700],
        ['quick-connect', '/settings/quick-connect', 'Connecter une TV', 560],
        ['friends', '/settings/friends', 'Amis', 640],
        ['apps', '/settings/apps', 'Appli PC et téléphone', 640],
      ];
      for (const [id, href, title, height] of pages) {
        await open(page, href);
        await expect(page.getByRole('heading', { name: title, exact: true }).first()).toBeVisible();
        await capture(page, theme, id, await top(page, height), [], { pad: 0 });
      }
    });

    test(`account, ${theme}`, async ({ page, mock }) => {
      await mock(member(theme, { kids: kidsMock({ pin: '1234' }) }));
      await open(page, '/settings');
      const card = page.getByRole('main').getByText('Alice', { exact: true }).locator('..').locator('..');
      await capture(page, theme, 'photo', card, []);
      await open(page, '/kids');
      const lea = page.getByRole('group', { name: 'Léa' });
      await expect(lea.getByText('10 ans et plus')).toBeVisible();
      await capture(page, theme, 'kids', lea, []);
    });
  });
}
