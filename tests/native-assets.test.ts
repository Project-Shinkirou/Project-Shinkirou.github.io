import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyNativeAssets } from '../src/lib/native-assets.ts';
const pins = JSON.parse(readFileSync('build/assembly-producers.json', 'utf8'));
test('release assets update only published architectures', () => {
  const matrix: Parameters<typeof applyNativeAssets>[0] = Object.keys(pins).map(plugin_id => ({plugin_id, repo:pins[plugin_id].repo,
    static_manager_targets: ['aarch64-unknown-linux-ohos'],
    targets: [{target:'aarch64-apple-ios',status:'blocked',reason:'old inventory'},
              {target:'x86_64-apple-ios',status:'blocked',reason:'simulator'},
              {target:'aarch64-unknown-linux-ohos',status:'static',reason:null}]}));
  applyNativeAssets(matrix, pins);
  for (const core of matrix) {
    assert.deepEqual(core.static_manager_targets, []);
    assert.equal(core.targets[2].status, 'supported');
    assert.equal(core.targets[1].status, 'blocked');
    assert.equal(core.targets.filter(t => t.status === 'supported').length, pins[core.plugin_id].assets.length);
    assert.ok(core.native_assets?.every(a => a.url.startsWith(core.repo + '/releases/download/')));
  }
  assert.throws(() => applyNativeAssets(matrix, {CrySirror:{...pins.CrySirror, repo:'other'}}));
  assert.throws(() => applyNativeAssets(matrix, {CrySirror:{...pins.CrySirror, assets:[...pins.CrySirror.assets,...pins.CrySirror.assets]}}));
});
