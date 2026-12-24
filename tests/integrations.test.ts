import test from 'node:test';
import assert from 'node:assert/strict';
import { integrations } from '../src/lib/integrations.ts';
import { coreAnchor, engineFamilies } from '../src/lib/platforms.ts';

test('integrated engines are searchable without creating releases or download targets', () => {
  assert.equal(engineFamilies(integrations, []).length, 11);
  assert.equal(new Set(integrations.map(row => coreAnchor(row.plugin_id))).size, 11);
  assert.equal(integrations.filter(row => row.core.startsWith('VNRevival')).length, 5);
  for (const row of integrations) {
    assert.ok(row.engineKey && row.candidatePlatforms);
    assert.equal(row.release, null);
    assert.equal(row.repo, '');
    assert.deepEqual(row.targets, []);
    assert.deepEqual(row.static_manager_targets, []);
  }
});
