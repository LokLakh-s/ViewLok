// Recherche's mode switch carries the person filter (lib/search/personCarry.ts, 19/10/2026): the library's Jellyfin person
// to the catalogue by their TMDB id, and back by the same id among the people Jellyfin lists; never by a name alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { JellyfinClient, RequestOptions } from '@/lib/jellyfin/client';
import { carriedPerson, tmdbPersonId } from '@/lib/search/personCarry';

function client(people: Record<string, { Name: string; ProviderIds?: Record<string, string> }>) {
  const calls: { path: string; query?: Record<string, unknown> }[] = [];
  const c: JellyfinClient = {
    baseUrl: 'https://tv.example',
    async request<T>(_m: string, path: string, o: RequestOptions = {}): Promise<T> {
      calls.push({ path, query: o.query as Record<string, unknown> });
      const id = /^\/Items\/(.+)$/.exec(path)?.[1];
      if (id) return { Id: id, ...people[id] } as T;
      if (path === '/Persons') {
        const term = String(o.query?.searchTerm ?? '').toLowerCase();
        return { Items: Object.entries(people).filter(([, p]) => p.Name.toLowerCase().includes(term)).map(([Id, p]) => ({ Id, ...p })), TotalRecordCount: 0 } as T;
      }
      throw new Error(`unexpected ${path}`);
    },
  };
  return { c, calls };
}

const people = {
  p1: { Name: 'Cate Blanchett', ProviderIds: { Tmdb: '112' } },
  p2: { Name: 'Tom Hardy', ProviderIds: { Imdb: 'nm0362766' } },
  // Same name, another person: only the TMDB id tells them apart.
  p3: { Name: 'Tom Hardy', ProviderIds: { Tmdb: '2524' } },
  p4: { Name: 'Tom Hardy Jr', ProviderIds: { tmdb: '999' } },
};

test('tmdbPersonId: the TMDB id whatever its key\'s case; none otherwise', () => {
  assert.equal(tmdbPersonId({ ProviderIds: { Tmdb: '112' } }), 112);
  assert.equal(tmdbPersonId({ ProviderIds: { tmdb: '999' } }), 999);
  assert.equal(tmdbPersonId({ ProviderIds: { Imdb: 'nm1' } }), null);
  assert.equal(tmdbPersonId({ ProviderIds: { Tmdb: 'x' } }), null);
  assert.equal(tmdbPersonId({}), null);
});

test('library → catalogue: the person\'s TMDB id and the name; nothing without the id, nothing without a person', async () => {
  const { c } = client(people);
  assert.deepEqual(await carriedPerson(c, { pid: 'p1', pname: 'Cate Blanchett', type: 'movie' }, 'catalog'), { person: '112', name: 'Cate Blanchett' });
  assert.deepEqual(await carriedPerson(c, { pid: 'p1' }, 'catalog'), { person: '112', name: 'Cate Blanchett' }, 'the name from Jellyfin when the address has none');
  assert.equal(await carriedPerson(c, { pid: 'p2', pname: 'Tom Hardy' }, 'catalog'), null);
  assert.equal(await carriedPerson(c, { type: 'movie' }, 'catalog'), null);
});

test('catalogue → library: the Jellyfin person with that TMDB id, never a namesake', async () => {
  const { c, calls } = client(people);
  assert.deepEqual(await carriedPerson(c, { mode: 'catalog', person: '2524', name: 'Tom Hardy' }, 'library'), { pid: 'p3', pname: 'Tom Hardy' });
  assert.deepEqual(calls.at(-1)?.query, { searchTerm: 'Tom Hardy', limit: 20, fields: ['ProviderIds'], enableImages: false, enableUserData: false });
  assert.equal(await carriedPerson(c, { mode: 'catalog', person: '77', name: 'Tom Hardy' }, 'library'), null, 'not on ViewLok');
  assert.equal(await carriedPerson(c, { mode: 'catalog', person: '2524' }, 'library'), null, 'no name to look for');
  assert.equal(await carriedPerson(c, { mode: 'catalog' }, 'library'), null);
});
