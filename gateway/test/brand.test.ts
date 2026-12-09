// The server's brand (src/brand/): the name filled in the texts and written in none of them, its colours in the
// e-mails. ViewLok's: test/private/brand.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brand } from '../src/brand/index.js';
import { noticeEmail, sender, subjectPrefix } from '../src/notify/email.js';
import { stringsFor } from '../src/notify/strings.js';

test('the texts: the name filled, and written out in none', () => {
  for (const lang of ['fr', 'en']) {
    const t = stringsFor(lang);
    assert.ok(t('notif_test_subject').includes(brand.name), lang);
    assert.doesNotMatch(t('notif_email_why_member'), /\{brand\}/);
    const source = readFileSync(new URL(`../src/notify/strings.${lang}.json`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /ViewLok|ViewLok/, lang);
  }
});

test('the e-mails: the brand\'s name and colours', () => {
  const { html } = noticeEmail('s', 'b', null, null, stringsFor('fr'), 'fr', 'https://films.example');
  assert.ok(html.includes(`bgcolor="${brand.mail.accent}"`) && html.includes(`background-color:${brand.mail.page}`));
  assert.ok(html.includes(`alt="${brand.name}"`));
  assert.equal(subjectPrefix(), `[${brand.name}] `);
  assert.deepEqual(sender('Someone <a@films.example>'), { name: brand.name, address: 'a@films.example' });
});
