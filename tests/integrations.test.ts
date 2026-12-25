import test from 'node:test';
import assert from 'node:assert/strict';
import { integrations, packageNote } from '../src/lib/integrations.ts';
import { coreAnchor, engineFamilies } from '../src/lib/platforms.ts';

test('integrated engines are searchable without creating releases or download targets', () => {
  assert.equal(engineFamilies(integrations, []).length, 12);
  assert.equal(new Set(integrations.map(row => coreAnchor(row.plugin_id))).size, 12);
  assert.equal(integrations.filter(row => row.core.startsWith('VNRevival')).length, 5);
  for (const row of integrations) {
    assert.ok(row.engineKey && row.candidatePlatforms);
    assert.equal(row.release, null);
    assert.equal(row.repo, '');
    assert.deepEqual(row.targets, []);
    assert.deepEqual(row.static_manager_targets, []);
  }
});

test('KID identifies the PSP detection requirement in each locale', () => {
  const kid = integrations.find(row => row.plugin_id === 'shinki.emu.kid-engine');
  assert.ok(kid?.candidatePlatforms);
  for (const locale of ['zh-cn', 'en', 'ja'] as const) {
    const note = packageNote(locale, kid.candidatePlatforms, kid.plugin_id);
    assert.match(note, /Manager 0\.8\.1/);
    assert.match(note, /Never7/);
    assert.match(note, /Ever17/);
  }
});
