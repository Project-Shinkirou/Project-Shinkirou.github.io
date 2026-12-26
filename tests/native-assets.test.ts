import { assemblyCores } from '../src/lib/platforms.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyNativeAssets } from '../src/lib/native-assets.ts';
const pins = JSON.parse(readFileSync('build/assembly-producers.json', 'utf8'));
test('release assets update only published architectures', () => {
  const matrix: Parameters<typeof applyNativeAssets>[0] = Object.keys(pins).map(plugin_id => ({plugin_id, repo:pins[plugin_id].repo,
    targets: [{target:'aarch64-apple-ios',status:'blocked',reason:'old inventory'},
              {target:'x86_64-apple-ios',status:'blocked',reason:'simulator'},
              {target:'aarch64-unknown-linux-ohos',status:'blocked',reason:null}]}));
  applyNativeAssets(matrix, pins);
  for (const core of matrix) {
    assert.equal(core.targets[2].status, 'supported');
    assert.equal(core.targets[1].status, 'blocked');
    assert.equal(core.targets.filter(t => t.status === 'supported').length, pins[core.plugin_id].assets.length);
    assert.ok(core.native_assets?.every(a => a.url.startsWith(core.repo + '/releases/download/')));
  }
  assert.throws(() => applyNativeAssets(matrix, {CrySirror:{...pins.CrySirror, repo:'other'}}));
  assert.throws(() => applyNativeAssets(matrix, {CrySirror:{...pins.CrySirror, assets:[...pins.CrySirror.assets,...pins.CrySirror.assets]}}));
});

test('Apple assets may be published after other native platforms', () => {
  const matrix: Parameters<typeof applyNativeAssets>[0] = [{
    plugin_id: 'ppsspp', repo: pins.ppsspp.repo, targets: [],
  }];
  const old = pins.ppsspp.assets.find((a: {name: string}) => a.name.endsWith('-linux-x86_64.zip'));
  const apple = {...old, tag: '2.0.1-shinki-5', name: old.name.replace('linux-x86_64', 'macos-aarch64')};
  const apply = (tag: string) => applyNativeAssets(matrix, {
    ppsspp: {...pins.ppsspp, assets: [old, {...apple, tag}]},
  });
  apply(apple.tag);
  assert.equal(matrix[0].targets[1].target, 'aarch64-apple-darwin');
  assert.ok(matrix[0].native_assets?.[0].url.includes('/' + pins.ppsspp.tag + '/'));
  assert.ok(matrix[0].native_assets?.[1].url.includes('/' + apple.tag + '/'));
  assert.throws(() => apply('../other'));
});

test('mobile availability follows only the released assembly architectures', () => {
  const core = { plugin_id: 'ppsspp', repo: pins.ppsspp.repo, targets: [] };
  const ios = pins.ppsspp.assets.find((a: {name: string}) => a.name.endsWith('-ios-aarch64.zip'));
  const ohos = pins.ppsspp.assets.find((a: {name: string}) => a.name.endsWith('-ohos-aarch64.zip'));
  for (const [asset, platform] of [[ios, 'ios'], [ohos, 'ohos']]) {
    const matrix = [{ ...core, targets: [] }];
    applyNativeAssets(matrix, {ppsspp: {...pins.ppsspp, assets: [asset]}});
    assert.deepEqual(assemblyCores(matrix).map(row => row.platform), [platform]);
  }
});

test('snapshot assembly tags require a short source commit and positive sequence', () => {
  const repo = 'https://github.com/Project-Shinkirou/example';
  const item = {plugin_id:'example', repo, targets:[]};
  const pin = {repo, tag:'snapshot-123456abcdef-shinki-18', assets:[
    {name:'shinki-emu-core-example-branch-main-123-ios-aarch64.zip',digest:'sha256:'+'b'.repeat(64)}
  ]};
  applyNativeAssets([item], {example:pin});
  for (const tag of ['snapshot-other-shinki-18','snapshot-123456abcdef-shinki-0','../other'])
    assert.throws(() => applyNativeAssets([item], {example:{...pin,tag}}));
});
