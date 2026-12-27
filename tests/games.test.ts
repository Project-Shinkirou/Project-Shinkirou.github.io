import test from 'node:test';
import assert from 'node:assert/strict';
import { groupGames } from '../src/lib/games.ts';
import type { CompatibilityEntry, PatchEntry } from '../src/lib/site-data.ts';

test('one game keeps all environments, newest first, without mutating the snapshot', () => {
  const compatibility = [1,3,2].map(updated_at_unix_ms => ({
    vn_id: 'v1', release_id: 'r1', updated_at_unix_ms,
  })) as CompatibilityEntry[];
  const games = groupGames({compatibility, patches: []});
  assert.deepEqual(games.get('v1')!.reports.map(r => r.updated_at_unix_ms), [3,2,1]);
  assert.deepEqual(compatibility.map(r => r.updated_at_unix_ms), [1,3,2]);
  assert.deepEqual([...games.get('v1')!.editions], ['r1']);
});

test('patch-only games retain their own editions and unbound recipes', () => {
  const patches = [
    {vn_ids:['v1','v2'], releases:[{vn_id:'v1',release_id:'r1'},{vn_id:'v2',release_id:'r2'}]},
    {vn_ids:['v3'], releases:[]},
  ] as PatchEntry[];
  const games = groupGames({compatibility:[],patches});
  assert.equal(games.size,3);
  assert.deepEqual([...games.get('v1')!.editions],['r1']);
  assert.deepEqual([...games.get('v2')!.editions],['r2']);
  assert.deepEqual(games.get('v3'),{reports:[],patches:[patches[1]],editions:new Set()});
});
