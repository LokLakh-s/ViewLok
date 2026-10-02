// The series' genres (asked 17/10/2026: "Science-Fiction & Fantastique" put science fiction and fantasy together):
// the rules (genres/rules.ts) on the production's 22 series as TMDB and IMDb gave them that day, OMDb's client
// (genres/omdb.ts), and the hourly pass (genres/job.ts) against a fake Jellyfin and a fake OMDb.
//
// Run with: npm test

import { openDb } from '../src/db.js';
import { SeriesGenres } from '../src/genres/job.js';
import { OmdbClient, OmdbError } from '../src/genres/omdb.js';
import { hasMergedGenre, refineSeriesGenres } from '../src/genres/rules.js';
import { JellyfinClient } from '../src/jellyfin.js';
import { startFakeHttp, type HttpRequest } from './helpers/fake-http.js';
import { assert, run, test } from './helpers/harness.js';

const SF = 'Science-Fiction & Fantastique';
const AA = 'Action & Adventure';

test("the production's series (17/10/2026): TMDB's kept, the merged ones cut by IMDb's, IMDb's horror, thriller, romance, history added", () => {
  const cases: [string, string[], string[] | null, string[]][] = [
    ['American Horror Story', ['Drame', 'Mystère', SF], ['Drama', 'Horror', 'Sci-Fi'], ['Drame', 'Mystère', 'Science-Fiction', 'Horreur']],
    ['Below', ['Drame', 'Mystère'], ['Drama', 'Horror', 'Mystery'], ['Drame', 'Mystère', 'Horreur']],
    ['The Boys', [AA, SF], ['Action', 'Comedy', 'Crime'], ['Action', 'Science-Fiction']],
    ['Carrie', ['Mystère', 'Drame', SF], ['Drama', 'Horror'], ['Mystère', 'Drame', 'Horreur']],
    ['Chuck', [AA, 'Comédie', 'Drame'], ['Action', 'Comedy', 'Drama'], ['Action', 'Comédie', 'Drame']],
    ['Fire Force', [AA, 'Animation', 'Comédie', SF], ['Animation', 'Action', 'Drama'], ['Action', 'Animation', 'Comédie', 'Science-Fiction']],
    ['Fringe', [SF, 'Drame', 'Mystère'], ['Drama', 'Mystery', 'Sci-Fi'], ['Science-Fiction', 'Drame', 'Mystère']],
    ['La Guerre des Royaumes', [AA, 'Drame', SF], ['Fantasy'], ['Action', 'Aventure', 'Drame', 'Fantastique']],
    ['Le Conte de deux cités', ['Drame', 'Mystère'], ['Adventure', 'Drama', 'History'], ['Drame', 'Mystère', 'Histoire']],
    ['The Leftovers', [SF, 'Drame'], ['Drama', 'Fantasy', 'Mystery'], ['Fantastique', 'Drame']],
    ['Les Noces des Lucioles', ['Animation', 'Drame'], ['History', 'Romance'], ['Animation', 'Drame', 'Histoire', 'Romance']],
    ['Les Shtisel', ['Drame'], ['Drama'], ['Drame']],
    ['Mentalist', ['Crime', 'Drame', 'Mystère'], ['Crime', 'Drama', 'Mystery'], ['Crime', 'Drame', 'Mystère']],
    ['Mr. Robot', ['Crime', 'Drame'], ['Crime', 'Drama', 'Thriller'], ['Crime', 'Drame', 'Thriller']],
    ['Obi-Wan Kenobi', [SF, AA], ['Action', 'Adventure', 'Sci-Fi'], ['Science-Fiction', 'Action', 'Aventure']],
    ['Paolo', ['Mystère'], null, ['Mystère']],
    ['Resident Alien', [SF], ['Comedy', 'Drama', 'Mystery'], ['Science-Fiction']],
    ['Star Wars : The Clone Wars', [AA, SF, 'Animation'], ['Animation', 'Action', 'Adventure'], ['Action', 'Aventure', 'Science-Fiction', 'Animation']],
    ['Star Wars: Tales of the Empire', ['Animation', SF, AA], ['Animation', 'Short', 'Action'], ['Animation', 'Science-Fiction', 'Action']],
    ['Star Wars: Tales of the Jedi', [AA, 'Animation', SF], ['Animation', 'Short', 'Action'], ['Action', 'Animation', 'Science-Fiction']],
    ['The White Lotus', ['Comédie', 'Drame', 'Mystère'], ['Comedy', 'Drama'], ['Comédie', 'Drame', 'Mystère']],
    ['Wynonna Earp', [AA, SF, 'Western'], ['Action', 'Drama', 'Fantasy'], ['Action', 'Fantastique', 'Western']],
  ];
  for (const [name, tmdb, imdb, expected] of cases) assert.deepEqual(refineSeriesGenres(tmdb, imdb), expected, name);
});

test("TMDB's English names too; War & Politics cut only when IMDb says war; each genre once", () => {
  assert.deepEqual(refineSeriesGenres(['Sci-Fi & Fantasy', 'Action & Adventure'], ['Fantasy', 'Adventure']), ['Fantastique', 'Aventure']);
  assert.deepEqual(refineSeriesGenres(['War & Politics', 'Drame'], ['War', 'Drama']), ['Guerre', 'Drame']);
  assert.deepEqual(refineSeriesGenres(['War & Politics'], ['Drama']), ['War & Politics'], 'politics alone: left as it is');
  assert.deepEqual(refineSeriesGenres([SF, 'Horreur'], ['Horror']), ['Horreur'], 'Horreur once');
  assert.deepEqual(refineSeriesGenres([SF], null), ['Science-Fiction'], 'IMDb silent: science fiction');
  assert.deepEqual(refineSeriesGenres([], ['Horror']), ['Horreur']);
  assert.equal(hasMergedGenre(['Drame', 'science-fiction & fantastique']), true);
  assert.equal(hasMergedGenre(['Drame', 'Science-Fiction', 'Fantastique']), false);
});

// ---- OMDb's client

const omdbServer = await startFakeHttp();
const KEY = 'k3y-never-shown';

test("OMDb: a title's genres; none for an unknown id or \"N/A\"; refusals and failures as errors, the key never in them", async () => {
  omdbServer.on('/', (r) => {
    const id = r.query.get('i');
    if (r.query.get('apikey') !== KEY) return { status: 401, json: { Response: 'False', Error: 'Invalid API key!' } };
    if (id === 'tt1') return { json: { Response: 'True', Title: 'Fringe', Genre: 'Drama, Mystery, Sci-Fi' } };
    if (id === 'tt2') return { json: { Response: 'True', Title: 'Paolo', Genre: 'N/A' } };
    if (id === 'tt9') return { status: 401, json: { Response: 'False', Error: 'Request limit reached!' } };
    return { json: { Response: 'False', Error: 'Incorrect IMDb ID.' } };
  });
  const omdb = new OmdbClient(KEY, omdbServer.url);
  assert.deepEqual(await omdb.genres('tt1'), ['Drama', 'Mystery', 'Sci-Fi']);
  assert.equal(await omdb.genres('tt2'), null);
  assert.equal(await omdb.genres('tt3'), null, 'unknown to OMDb');
  const refusal = async (client: OmdbClient, id: string) => {
    try {
      await client.genres(id);
    } catch (err) {
      return err;
    }
    return null;
  };
  const limit = await refusal(omdb, 'tt9');
  assert.ok(limit instanceof OmdbError && limit.refused, 'the day\'s calls spent');
  const badKey = await refusal(new OmdbClient('wrong', omdbServer.url), 'tt1');
  assert.ok(badKey instanceof OmdbError && badKey.refused && !badKey.message.includes('wrong'), String(badKey));
  const down = await refusal(new OmdbClient(KEY, 'http://127.0.0.1:9'), 'tt1');
  assert.ok(down instanceof OmdbError && !down.refused && !down.message.includes(KEY), String(down));
  assert.ok(!String(limit).includes(KEY));
});

// ---- The pass

const jf = await startFakeHttp();
const ADMIN = 'a'.repeat(32);
const OLD = '2026-01-01T00:00:00.0000000Z';
const NOW = new Date('2026-10-17T12:00:00Z');

interface Series {
  Id: string;
  Name: string;
  Genres: string[];
  ProviderIds: Record<string, string>;
  LockData: boolean;
  LockedFields: string[];
  OfficialRating?: string;
  DateCreated: string;
  [field: string]: unknown;
}

const series = (n: number, name: string, genres: string[], imdb: string | null, more: Partial<Series> = {}): Series => ({
  Id: String(n).padStart(32, '0'), Name: name, Type: 'Series', Genres: genres, ProviderIds: imdb ? { Tmdb: String(n), Imdb: imdb } : { Tmdb: String(n) },
  LockData: false, LockedFields: [], OfficialRating: 'FR-12', DateCreated: OLD, Overview: `${name}, the overview`, Tags: ['tag'],
  Studios: [{ Name: 'HBO', Id: 'b'.repeat(32) }], People: [{ Name: 'Anna Torv', Role: 'Olivia', Type: 'Actor', Id: 'c'.repeat(32) }], ...more,
});

let library: Series[] = [];
const saved: { id: string; body: Record<string, unknown> }[] = [];
let failSave = false;
let users = [{ Id: ADMIN, Name: 'admin', Policy: { IsAdministrator: true } }];
const IMDB: Record<string, string> = { tt1: 'Drama, Mystery, Sci-Fi', tt2: 'Drama, Horror', tt3: 'Drama', tt4: 'Fantasy', tt5: 'Horror' };
let omdbRefuses = false;
/** Genres the reading of an item says, unlike its listing (a refresh in between). */
const changedSince: Record<string, string[]> = {};

const byId = (path: string) => library.find((s) => s.Id === path.split('/').pop());
jf.on('/Users', () => ({ json: users }));
jf.on('/Items', (r) => {
  const start = Number(r.query.get('startIndex') ?? 0);
  const limit = Number(r.query.get('limit') ?? 300);
  return { json: { Items: library.slice(start, start + limit).map(({ People: _people, ...s }) => s), TotalRecordCount: library.length } };
});
jf.on(/^\/Items\/[0-9a-f]{32}$/, (r: HttpRequest) => {
  const s = byId(r.path);
  if (r.method === 'GET') return s ? { json: { ...structuredClone(s), ...(changedSince[s.Id] ? { Genres: changedSince[s.Id] } : {}) } } : { status: 404, text: 'not found' };
  if (failSave) return { status: 500, text: 'boom' };
  const body = JSON.parse(r.body) as Record<string, unknown>;
  saved.push({ id: s!.Id, body });
  Object.assign(s!, body);
  return { status: 204, text: '' };
});
const omdbFake = await startFakeHttp();
omdbFake.on('/', (r) => (omdbRefuses
  ? { status: 401, json: { Response: 'False', Error: 'Request limit reached!' } }
  : IMDB[r.query.get('i') ?? ''] ? { json: { Response: 'True', Genre: IMDB[r.query.get('i')!] } } : { json: { Response: 'False', Error: 'Incorrect IMDb ID.' } }));

const lines: string[] = [];
const log = {
  info: (o: unknown, m?: string) => lines.push(`${m ?? o} ${m ? JSON.stringify(o) : ''}`),
  warn: (o: unknown, m?: string) => lines.push(`WARN ${m ?? o} ${m ? JSON.stringify(o) : ''}`),
  error: (o: unknown, m?: string) => lines.push(`ERROR ${m ?? o} ${m ? JSON.stringify(o) : ''}`),
  debug: () => undefined,
} as never;
const db = openDb(':memory:');
const job = new SeriesGenres({ db, jellyfin: new JellyfinClient(jf.url, 'api-key'), omdb: new OmdbClient(KEY, omdbFake.url), log, now: () => NOW });
const omdbCalls = () => omdbFake.calls('/').map((r) => r.query.get('i'));

test('a pass: merged genres cut, IMDb\'s horror added, the rest left; locked, whole-locked, new and genre-less series untouched', async () => {
  library = [
    series(1, 'Fringe', [SF, 'Drame', 'Mystère'], 'tt1'),
    series(2, 'Below', ['Drame', 'Mystère'], 'tt2'),
    series(3, 'Shtisel', ['Drame'], 'tt3'),
    series(4, 'Locked by an admin', [SF, 'Drame'], 'tt4', { LockedFields: ['Genres'] }),
    series(5, 'All locked', [SF], 'tt5', { LockData: true }),
    series(6, 'Just added', [SF], 'tt1', { DateCreated: '2026-10-17T11:30:00.0000000Z' }),
    series(7, 'No genres yet', [], 'tt1'),
    series(8, 'Unknown to IMDb', [AA], 'tt0'),
  ];
  assert.deepEqual(job.state(), { lastRunAt: null, nextAt: null, running: false, lastError: null }, 'never run, not started');
  const r = await job.run();
  assert.deepEqual(r, { written: 3, resaved: 0, unchanged: 1, stopped: null });
  assert.deepEqual(job.state(), { lastRunAt: NOW.getTime(), nextAt: null, running: false, lastError: null }, "the dashboard's last pass");
  assert.deepEqual(omdbCalls(), ['tt1', 'tt2', 'tt3', 'tt0'], 'one call for each series looked at');
  assert.deepEqual(saved.map((s) => [s.id.slice(-1), s.body.Genres]), [
    ['1', ['Science-Fiction', 'Drame', 'Mystère']], ['2', ['Drame', 'Mystère', 'Horreur']], ['8', ['Action', 'Aventure']],
  ]);
  const fringe = saved[0]!.body;
  assert.deepEqual(fringe.LockedFields, ['Genres'], 'locked against refreshes');
  assert.equal(fringe.People, undefined, 'the people left as they are');
  assert.deepEqual([fringe.Name, fringe.Overview, fringe.Tags, fringe.Studios, fringe.OfficialRating, fringe.DateCreated],
    ['Fringe', 'Fringe, the overview', ['tag'], [{ Name: 'HBO', Id: 'b'.repeat(32) }], 'FR-12', OLD], 'the rest sent back as read');
  assert.equal(jf.calls(/^\/Items\/0+1$/).find((c) => c.method === 'GET')!.query.get('userId'), ADMIN, 'read as an administrator');
  assert.ok(lines.some((l) => l.startsWith('series genres saved') && l.includes('"Fringe"')));
});

test('the next pass: nothing asked again, nothing saved', async () => {
  saved.length = 0;
  omdbFake.requests.length = 0;
  assert.deepEqual(await job.run(), { written: 0, resaved: 0, unchanged: 0, stopped: null });
  assert.deepEqual(omdbCalls(), []);
  assert.equal(saved.length, 0);
});

test("a series ViewLok saved: its new rating saves it again (for its episodes); merged genres back (a refresh) are cut again", async () => {
  saved.length = 0;
  library[0]!.OfficialRating = 'FR-16';
  library[2]!.OfficialRating = 'FR-16';
  assert.deepEqual(await job.run(), { written: 0, resaved: 1, unchanged: 0, stopped: null }, 'Shtisel was not saved by ViewLok: its episodes inherit');
  assert.deepEqual(saved.map((s) => [s.id.slice(-1), s.body.Genres, s.body.OfficialRating]), [['1', ['Science-Fiction', 'Drame', 'Mystère'], 'FR-16']]);
  assert.deepEqual(await job.run(), { written: 0, resaved: 0, unchanged: 0, stopped: null }, 'once');

  saved.length = 0;
  library[1]!.Genres = ['Drame', SF];
  assert.deepEqual(await job.run(), { written: 1, resaved: 0, unchanged: 0, stopped: null }, 'locked by ViewLok itself: cut again');
  assert.deepEqual(saved[0]!.body.Genres, ['Drame', 'Horreur']);
});

test('a series added an hour ago is looked at; one changed between the listing and the reading waits', async () => {
  saved.length = 0;
  library[5]!.DateCreated = '2026-10-17T11:00:00.0000000Z';
  changedSince[library[5]!.Id] = ['Drame'];
  assert.deepEqual(await job.run(), { written: 0, resaved: 0, unchanged: 0, stopped: null });
  assert.equal(saved.length, 0, 'not saved');
  delete changedSince[library[5]!.Id];
});

test('OMDb refusing stops the pass, nothing recorded; a failed save is tried again next time; no administrator, no save', async () => {
  saved.length = 0;
  lines.length = 0;
  omdbRefuses = true;
  const r = await job.run();
  assert.equal(r.written, 0);
  assert.match(r.stopped ?? '', /limit/);
  assert.ok(lines.some((l) => l.startsWith('ERROR series genres: OMDb refused')) && !lines.some((l) => l.includes(KEY)));
  omdbRefuses = false;

  failSave = true;
  assert.deepEqual(await job.run(), { written: 0, resaved: 0, unchanged: 0, stopped: null });
  assert.ok(lines.some((l) => l.startsWith('WARN series genres: the series could not be saved') && l.includes('Just added')));
  failSave = false;
  assert.deepEqual(await job.run(), { written: 1, resaved: 0, unchanged: 0, stopped: null }, 'tried again');
  assert.deepEqual(saved.at(-1)!.body.Genres, ['Science-Fiction']);

  users = [{ Id: ADMIN, Name: 'admin', Policy: { IsAdministrator: false } }];
  library.push(series(9, 'Nobody to read it as', [SF], 'tt1'));
  assert.equal((await job.run()).stopped, 'no administrator');
});

test('start: a pass after the first delay, then on schedule; stop ends it', async () => {
  library.push(series(10, 'Scheduled', [SF], 'tt4'));
  users = [{ Id: ADMIN, Name: 'admin', Policy: { IsAdministrator: true } }];
  saved.length = 0;
  job.start(10, 60_000);
  for (let i = 0; i < 50 && !saved.some((s) => s.body.Name === 'Scheduled'); i++) await new Promise((r) => setTimeout(r, 20));
  job.stop();
  assert.deepEqual(saved.find((s) => s.body.Name === 'Scheduled')?.body.Genres, ['Fantastique']);
});

await run(async () => {
  db.close();
  await jf.close();
  await omdbServer.close();
  await omdbFake.close();
});
