import test from 'node:test';
import assert from 'node:assert/strict';
import { integrations, kidNote, packageNote } from '../src/lib/integrations.ts';
import { catalogTitle, coreAnchor, engineFamilies } from '../src/lib/platforms.ts';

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

test('KID identifies the PSP detection requirement in each locale', () => {
  const kid = integrations.find(row => row.plugin_id === 'shinki.emu.kid-engine');
  assert.equal(kid, undefined);
  for (const locale of ['zh-cn', 'en', 'ja'] as const) {
    const note = kidNote[locale];
    assert.match(note, /Manager 0\.8\.1/);
    assert.match(note, /Never7/);
    assert.match(note, /Ever17/);
  }
});

test('catalog titles keep project names distinct from package ids and engine families', () => {
  assert.equal(catalogTitle('sgre-rs', 'Kaleido ADV Workshop'), 'SGRE-rs');
  assert.equal(catalogTitle('sgre-rs', 'sgre-rs'), 'SGRE-rs');
  assert.equal(catalogTitle('sena-rs', 'Sena'), 'Sena-rs');
  assert.equal(catalogTitle('siglus_rs', 'siglus-rs'), 'Siglus-rs');
  assert.equal(catalogTitle('cmvs-rs', 'cmvs-rs'), 'CMVS-rs');
  assert.equal(catalogTitle('shinki.emu.cmvs', 'Shinki CMVS'), 'Shinki CMVS');
  assert.equal(catalogTitle('mahoyo-steam-android-port', 'Mahoyo'), 'Mahoyo');
});
