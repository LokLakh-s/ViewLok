// The members' guide (lib/guide.ts, 21/10/2026): which tabs and sections a member sees, every text in both languages,
// every mark explained, every picture shipped in both themes, every « Y aller » leading to a screen of the app, the
// home's band. The bricks' chapters: test/private/guide.test.ts.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { setLang, t, type Key } from '@/i18n';
import {
  GUIDE_TABS, guideBannerDue, guideTab, guideTabs, keyName, markGuideSeen, markKeys, PLAYER_KEYS, REQUEST_STATUSES, sectionKey, tabKey,
  type GuideChapter, type GuideFacts,
} from '@/lib/guide';
import { GUIDE_SHOTS, type GuideShotId } from '@/lib/guideShots';
import { memoryStore } from '@/lib/storage';

const MEMBER: GuideFacts = { catalog: true, child: false, parent: false, download: false, deviceList: false, accountEmail: false };
const CHAPTER: GuideChapter = { id: 'brick', icon: 'radio-outline', texts: 'brick.chapter', sections: [{ id: 'one', href: '/brick' }], questions: [{ id: 'qBrick' }] };
const ids = (f: GuideFacts) => guideTabs(f).map((tab) => tab.id);
const sections = (f: GuideFacts, tab: string) => guideTabs(f).find((x) => x.id === tab)?.sections.map((s) => s.id) ?? [];

test('a member sees only what their account has', () => {
  assert.deepEqual(ids(MEMBER), ['start', 'watch', 'request', 'mine', 'settings', 'account', 'faq']);
  // A child account: nothing to request, no report.
  const child = { ...MEMBER, child: true };
  assert.deepEqual(ids(child), ['start', 'watch', 'mine', 'settings', 'account', 'faq']);
  assert.equal(sections(child, 'account').includes('report'), false);
  assert.equal(sections(child, 'settings').includes('friends'), false);
  // The catalogue hidden: no requests, no "Mes médias", no bell.
  const hidden = { ...MEMBER, catalog: false };
  assert.deepEqual(ids(hidden), ['start', 'watch', 'settings', 'account', 'faq']);
  assert.equal(sections(hidden, 'start').includes('bell'), false);
  // A parent: their children's section.
  assert.equal(sections(MEMBER, 'account').includes('kids'), false);
  assert.equal(sections({ ...MEMBER, parent: true }, 'account').includes('kids'), true);
  // Allowed to download: watching without the network in the Android app.
  assert.equal(sections(MEMBER, 'watch').includes('offline'), false);
  assert.equal(sections({ ...MEMBER, download: true }, 'watch').includes('offline'), true);
  // The devices listed at the sign-in, the account's e-mail: where a brick has them.
  assert.deepEqual(sections(MEMBER, 'account'), ['photo', 'menu', 'report']);
  assert.equal(sections(MEMBER, 'faq').includes('qDevices'), false);
  assert.deepEqual(sections({ ...MEMBER, deviceList: true, accountEmail: true }, 'account'), ['photo', 'menu', 'report', 'devices', 'email']);
  assert.equal(sections({ ...MEMBER, deviceList: true }, 'faq').includes('qDevices'), true);
  // An address names a tab; one this member lacks (or none) opens the first.
  assert.equal(guideTab(guideTabs(MEMBER), 'mine').id, 'mine');
  assert.equal(guideTab(guideTabs(MEMBER), 'brick').id, 'start');
  assert.equal(guideTab(guideTabs(MEMBER), undefined).id, 'start');
});

test('a brick\'s chapter: its tab before « Réglages », its questions after the others, its own texts', () => {
  const tabs = guideTabs(MEMBER, [CHAPTER]);
  assert.deepEqual(tabs.map((tab) => tab.id), ['start', 'watch', 'request', 'mine', 'brick', 'settings', 'account', 'faq']);
  const brick = guideTab(tabs, 'brick');
  assert.equal(tabKey(brick, 'intro'), 'brick.chapter.intro');
  assert.equal(sectionKey(brick.sections[0]!, 'title'), 'brick.chapter.s.one.title');
  const last = tabs.at(-1)!.sections.at(-1)!;
  assert.equal(sectionKey(last, 'text'), 'brick.chapter.s.qBrick.text');
  assert.equal(sectionKey(tabs.at(-1)!.sections[0]!, 'text'), 'guide.s.qReady.text');
  // Without « Mes médias » too (the catalogue hidden).
  assert.deepEqual(guideTabs({ ...MEMBER, catalog: false }, [CHAPTER]).map((tab) => tab.id), ['start', 'watch', 'brick', 'settings', 'account', 'faq']);
});

test('every text, in French and in English: titles, texts, each mark, tips, keys, statuses', () => {
  const keys: Key[] = [];
  for (const tab of GUIDE_TABS) {
    keys.push(tabKey(tab, 'tab'), tabKey(tab, 'intro'), tabKey(tab, 'hint'));
    for (const s of tab.sections) {
      keys.push(sectionKey(s, 'title'), sectionKey(s, 'text'));
      if (s.tip) keys.push(sectionKey(s, 'tip'));
      if (s.shot) keys.push(...markKeys(s, GUIDE_SHOTS[s.shot]));
      if (s.phoneShot) keys.push(...markKeys(s, GUIDE_SHOTS[s.phoneShot], true));
    }
  }
  for (const { keys: caps, what } of PLAYER_KEYS) {
    keys.push(`guide.keys.${what}` as Key);
    for (const k of caps) if (keyName(k)) keys.push(`guide.keys.names.${keyName(k)}` as Key);
  }
  for (const { id } of REQUEST_STATUSES) keys.push(`guide.statuses.${id}.label` as Key, `guide.statuses.${id}.text` as Key);
  try {
    for (const lang of ['fr', 'en'] as const) {
      setLang(lang);
      const missing = keys.filter((k) => t(k) === k);
      assert.deepEqual(missing, [], `missing in ${lang}`);
    }
  } finally {
    setLang('fr');
  }
  // Nothing about the administration: the guide's words never send a member to its pages.
  const all = keys.map((k) => t(k)).join('\n');
  assert.doesNotMatch(all, /Administration|\/admin|tableau de bord/i);
});

test('every picture\'s marks inside it', () => {
  const used = new Set<GuideShotId>();
  for (const tab of GUIDE_TABS) for (const s of tab.sections) for (const shot of [s.shot, s.phoneShot]) if (shot) used.add(shot);
  for (const shot of used) {
    for (const [x, y, w, h] of GUIDE_SHOTS[shot].marks) assert.ok(x >= -0.01 && y >= -0.01 && x + w <= 1.01 && y + h <= 1.01, `${shot}: a mark outside`);
  }
});

test('« Y aller » leads to a screen of the app', () => {
  const route = (href: string) => {
    const path = href.split('?')[0]!.replace(/\/$/, '');
    const base = `src/app/(app)${path}`;
    return existsSync(`${base}.tsx`) || existsSync(`${base}/index.tsx`) || (path === '' && existsSync('src/app/(app)/index.tsx'));
  };
  for (const tab of guideTabs({ ...MEMBER, parent: true, download: true })) for (const s of tab.sections) if (s.href) assert.ok(route(s.href), `${s.id}: ${s.href}`);
});

test('the home\'s band: until closed or until the guide is opened, on this device', () => {
  const store = memoryStore();
  assert.equal(guideBannerDue(store), true);
  markGuideSeen(store);
  assert.equal(guideBannerDue(store), false);
});
