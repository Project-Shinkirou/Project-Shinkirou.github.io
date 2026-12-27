import test from 'node:test';
import assert from 'node:assert/strict';
import { integrations, packageNote } from '../src/lib/integrations.ts';
import { catalogTitle, parseCoreTitles } from '../src/lib/site-data.ts';
import { coreAnchor, engineFamilies } from '../src/lib/platforms.ts';

test('integrated engines are searchable without creating releases or download targets', () => {
  assert.equal(engineFamilies(integrations, []).length, 6);
  assert.equal(new Set(integrations.map(row => coreAnchor(row.plugin_id))).size, integrations.length);
  const variants = integrations.filter(row => row.core.startsWith('VNRevival'));
  assert.equal(variants.length, 1);
  assert.equal(variants[0].plugin_id, 'VNRevival');
  assert.equal(variants[0].upstream, 'https://github.com/Yamato6/VNRevival');
  assert.deepEqual(variants[0].logical_cores.map(row => row.id), [
    'shinki.overflow-adv2.vnr', 'shinki.overflow-adv3.vnr', 'shinki.overflow-mainsys.vnr',
    'shinki.overflow-mainsystem.vnr', 'shinki.topcat-tcd3.vnr',
  ]);
  for (const row of integrations) {
    assert.ok(row.engineKey && row.candidatePlatforms);
    assert.equal(row.release, null);
    assert.equal(row.repo, 'https://github.com/Project-Shinkirou/' + (row.plugin_id === 'onscripter-yuri' ? 'OnscripterYuri' : row.plugin_id));
    for (const locale of ['zh-cn', 'en', 'ja'] as const) {
      assert.ok(packageNote(locale, row.candidatePlatforms).includes(row.candidatePlatforms));
    }
    assert.deepEqual(row.targets, []);
  }
});

test('catalog titles come from metadata and fall back to package names', () => {
  const titles = parseCoreTitles({demo: 'Project-rs'});
  assert.equal(catalogTitle(titles, 'demo', 'Engine'), 'Project-rs');
  assert.equal(catalogTitle(titles, 'unknown', 'Engine'), 'Engine');
  assert.equal(catalogTitle(undefined, 'demo', 'Engine'), 'Engine');
  assert.throws(() => parseCoreTitles({demo: '  '}));
  assert.throws(() => parseCoreTitles({'..': 'Demo'}));
});
