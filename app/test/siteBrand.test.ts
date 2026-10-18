import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import { t } from '@/i18n';
import {
  loadSiteBrand, misfit, NO_SITE_BRAND, onSiteBrand, parseSiteBrand, pictureUrl, setSiteBrand, siteAccent, siteBrand, siteBrandName, storeForTests,
} from '@/lib/siteBrand';
import { memoryStore } from '@/lib/storageCore';
import { defaultTheme } from '@/ui/theme';

const V = 'a1b2c3d4e5f6';

test('the server\'s answer: read, what is not one left out; none is the brand\'s', () => {
  assert.equal(parseSiteBrand(null), null);
  assert.equal(parseSiteBrand({ Name: 'Ciné' }), null, 'Editable says it is one');
  assert.deepEqual(parseSiteBrand({ Editable: false }), NO_SITE_BRAND);
  assert.deepEqual(parseSiteBrand({
    Editable: true, Name: '  Ciné Dupont ', Accent: '#FF7A59',
    Pictures: { Logo: { Version: V, Width: 512, Height: 512 }, Favicon: { Version: 'not hex', Width: 64, Height: 64 }, Wordmark: { Version: V, Width: 0, Height: 120 }, Other: { Version: V, Width: 1, Height: 1 } },
  }), { editable: true, name: 'Ciné Dupont', accent: '#ff7a59', pictures: { Logo: { version: V, width: 512, height: 512 } } });
  assert.equal(parseSiteBrand({ Editable: true, Accent: 'red' })!.accent, null);
});

test('kept on the device, told to who listens; the name in the texts, the colour the theme until a member picks one', () => {
  const store = memoryStore();
  storeForTests(store);
  assert.equal(siteBrandName(), brand.name);
  let told = 0;
  const stop = onSiteBrand(() => told++);
  setSiteBrand({ editable: true, name: 'Ciné Dupont', accent: '#ff7a59', pictures: { Logo: { version: V, width: 512, height: 512 } } });
  setSiteBrand({ editable: true, name: 'Ciné Dupont', accent: '#ff7a59', pictures: { Logo: { version: V, width: 512, height: 512 } } });
  stop();
  assert.equal(told, 1, 'the same again tells no one');
  assert.equal(siteBrandName(), 'Ciné Dupont');
  assert.equal(t('prefs.version', { version: '1.0.0' }), 'Ciné Dupont 1.0.0');
  assert.equal(siteAccent(), '#ff7a59');
  assert.deepEqual(defaultTheme(), { base: 'dark', accent: '#ff7a59' });
  assert.match(pictureUrl('Logo')!, new RegExp(`/Brand/Picture/Logo\\?v=${V}$`));
  assert.equal(pictureUrl('Favicon'), null);
  // The next start: what was kept.
  storeForTests(memoryStore(store.dump()));
  assert.equal(siteBrand().name, 'Ciné Dupont');
  setSiteBrand(NO_SITE_BRAND);
  assert.equal(siteBrandName(), brand.name);
  assert.deepEqual(defaultTheme(), { preset: brand.theme.id });
});

test('a colour not among those offered leaves the brand\'s theme', () => {
  storeForTests(memoryStore());
  setSiteBrand({ editable: true, name: null, accent: '#123456', pictures: {} });
  assert.deepEqual(defaultTheme(), { preset: brand.theme.id });
  setSiteBrand(NO_SITE_BRAND);
});

test('read from the server; unread (offline, a 404), kept as it was', async () => {
  storeForTests(memoryStore());
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  await loadSiteBrand(answer(200, { Editable: true, Name: 'Ciné', Pictures: {} }));
  assert.equal(siteBrand().name, 'Ciné');
  await loadSiteBrand(answer(404, {}));
  assert.equal(siteBrand().name, 'Ciné');
  await loadSiteBrand((async () => { throw new TypeError('offline'); }) as unknown as typeof fetch);
  assert.equal(siteBrand().name, 'Ciné');
  setSiteBrand(NO_SITE_BRAND);
});

test('each picture checked before it is sent, as the server does', () => {
  const MB = 1024 * 1024;
  assert.equal(misfit('Logo', 'image/png', 200_000, 512, 512), null);
  assert.deepEqual(misfit('Logo', 'image/jpeg', 200_000, 512, 512), { why: 'type' });
  assert.deepEqual(misfit('Logo', 'image/png', 2 * MB, 512, 512), { why: 'heavy', max: MB });
  assert.deepEqual(misfit('Logo', 'image/png', 1000, 600, 500), { why: 'square' });
  assert.deepEqual(misfit('Logo', 'image/png', 1000, 256, 256), { why: 'small', min: 512 });
  assert.deepEqual(misfit('Logo', 'image/png', 1000, 0, 0), { why: 'unread' });
  assert.equal(misfit('Wordmark', 'image/webp', 1000, 600, 120), null);
  assert.deepEqual(misfit('Wordmark', 'image/webp', 1000, 600, 100), { why: 'high', min: 120 });
  assert.deepEqual(misfit('Wordmark', 'image/webp', 1000, 1000, 120), { why: 'wide', max: 6 });
  assert.deepEqual(misfit('Favicon', 'image/png', 300 * 1024, 64, 64), { why: 'heavy', max: 256 * 1024 });
  assert.equal(misfit('MailBanner', 'image/jpeg', 1000, 2400, 986), null);
  assert.deepEqual(misfit('MailBanner', 'image/jpeg', 1000, 1200, 800), { why: 'banner' });
  assert.deepEqual(misfit('MailBanner', 'image/jpeg', 1000, 600, 246), { why: 'small', min: 1200 });
  assert.equal(misfit('SignInBackground', 'image/webp', 3 * MB, 1920, 1080), null);
  assert.deepEqual(misfit('SignInBackground', 'image/jpeg', 1000, 1080, 1920), { why: 'landscape' });
  assert.deepEqual(misfit('SignInBackground', 'image/jpeg', 1000, 1024, 576), { why: 'small', min: 1280 });
});
