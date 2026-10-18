// "Retirer de « Continuer à regarder »" (lib/jellycrowd/continueWatching.ts): JellyCrowd 1.6's rule
// (HiddenResumePolicy.cs) on ViewLok's own rows - a movie by itself, an episode by its show - and
// the extra items a row asks for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraLimit, isHidden, MAX_EXTRA, withoutHidden, type HiddenResumeEntry } from '@/lib/jellycrowd/continueWatching';

const entry = (ItemId: string, SeriesId: string | null = null): HiddenResumeEntry => ({ ItemId, SeriesId, Title: 'T', HiddenAtUtc: '2026-10-02T00:00:00Z' });

test('isHidden: a movie by its id; a show by any of its episodes, or itself; ids compared without dashes nor case', () => {
  const hidden = [entry('movie-1'), entry('ep-9', 'AB-CD')];
  assert.ok(isHidden({ Id: 'movie-1' }, hidden));
  assert.ok(!isHidden({ Id: 'movie-2' }, hidden));
  assert.ok(isHidden({ Id: 'ep-10', SeriesId: 'abcd' }, hidden), 'another episode of the removed show');
  assert.ok(isHidden({ Id: 'abcd' }, hidden), 'the show itself');
  assert.ok(!isHidden({ Id: 'ep-9-other', SeriesId: 'zz' }, [entry('ep-9-other-x', 'abcd')]));
  assert.ok(!isHidden({ Id: 'ep-9' }, [entry('ep-9', 'abcd')]), 'an episode entry targets its show, not the id alone');
});

test('withoutHidden: the removed ones dropped, then back to the row\'s length', () => {
  const items = [{ Id: 'a' }, { Id: 'b' }, { Id: 'c' }, { Id: 'd' }];
  assert.deepEqual(withoutHidden(items, [entry('b')], 2).map((i) => i.Id), ['a', 'c']);
  assert.deepEqual(withoutHidden(items, [], 10).map((i) => i.Id), ['a', 'b', 'c', 'd']);
});

test('extraLimit: one more per removal, 50 at most (HiddenResumePolicy.MaxExtra)', () => {
  assert.equal(extraLimit(0), 0);
  assert.equal(extraLimit(3), 3);
  assert.equal(extraLimit(500), MAX_EXTRA);
  assert.equal(MAX_EXTRA, 50);
});
