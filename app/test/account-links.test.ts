// The account menu's « Donner mon avis » and « Soutenir » (lib/accountLinks.ts, docs/VERSION-PUBLIQUE.md decision 12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminLinks, donateLink, feedbackHref } from '../src/lib/accountLinks';
import type { AccountLinks } from '../src/bricks/types';

const FROM = { version: '1.2.3', platform: 'web', screen: '/discover' };
const MARK = 7;
const BRICK: AccountLinks = {
  feedback: ({ version, platform, screen }) => `https://brick.example/form?v=${version}&p=${platform}&from=${encodeURIComponent(screen)}`,
  donate: { url: 'https://brick.example/donate/', label: 'member.nav.feedback', mark: MARK },
};
const NONE = adminLinks(null);

test("the administrator's links: well-formed http(s) only", () => {
  assert.deepEqual(adminLinks({ FeedbackLinkUrl: ' https://form.example/ ', SupportLinkUrl: 'https://ko-fi.com/x' }),
    { feedback: 'https://form.example/', donate: 'https://ko-fi.com/x' });
  assert.deepEqual(adminLinks({ FeedbackLinkUrl: 'javascript:alert(1)', SupportLinkUrl: '' }), { feedback: null, donate: null });
  assert.deepEqual(NONE, { feedback: null, donate: null });
});

test('Donner mon avis: the administrator\'s, else the brick\'s form told where from, else none', () => {
  const admin = adminLinks({ FeedbackLinkUrl: 'https://form.example/' });
  assert.equal(feedbackHref(admin, BRICK, FROM), 'https://form.example/');
  assert.equal(feedbackHref(NONE, BRICK, FROM), 'https://brick.example/form?v=1.2.3&p=web&from=%2Fdiscover');
  assert.equal(feedbackHref(NONE, {}, FROM), null);
});

test("Soutenir: the administrator's with the core's words, the brick's with its own, else none", () => {
  assert.deepEqual(donateLink(adminLinks({ SupportLinkUrl: 'https://ko-fi.com/x' }), BRICK), { url: 'https://ko-fi.com/x', label: 'member.nav.donate', mark: null });
  assert.deepEqual(donateLink(NONE, BRICK), { url: 'https://brick.example/donate/', label: 'member.nav.feedback', mark: MARK });
  // The administrator set the brick's own page: still the brick's words and mark.
  assert.deepEqual(donateLink(adminLinks({ SupportLinkUrl: 'https://brick.example/donate/' }), BRICK), { url: 'https://brick.example/donate/', label: 'member.nav.feedback', mark: MARK });
  assert.deepEqual(donateLink(adminLinks({ SupportLinkUrl: 'https://ko-fi.com/x' }), {}), { url: 'https://ko-fi.com/x', label: 'member.nav.donate', mark: null });
  assert.equal(donateLink(NONE, {}), null);
});
