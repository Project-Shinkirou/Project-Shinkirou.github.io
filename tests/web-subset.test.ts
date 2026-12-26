import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWebReleases, nativeImplementationsDigest } from '../src/lib/web-releases.ts';
import { applyNativeAssets } from '../src/lib/native-assets.ts';
import { mergeCatalogInventory } from '../src/lib/catalog-inventory.ts';
import { assemblyCores, webScopeLabel } from '../src/lib/platforms.ts';
import type { RuntimeCoreRelease } from '../src/lib/site-data.ts';

const plugin = 'multi';
const repo = 'https://github.com/Project-Shinkirou/multi';
const commit = 'a'.repeat(40);
const tag = '1.2.3-shinki-12';
const version = 'branch-main-' + 'b'.repeat(64);
const implementations = Array.from({length: 34}, (_, i) => ({
  plugin_id: 'engine-' + String(i).padStart(2, '0'), family_id: 'family-' + i,
}));
const subset = [implementations[1]];
const names = {
  'wasm32-unknown-unknown': 'web-wasm32',
  'x86_64-pc-windows-msvc': 'windows-x86_64',
  'x86_64-unknown-linux-gnu': 'linux-x86_64',
  'aarch64-apple-darwin': 'macos-aarch64',
  'x86_64-apple-darwin': 'macos-x86_64',
  'aarch64-linux-android': 'android-aarch64',
  'x86_64-linux-android': 'android-x86_64',
};

const pin = {repo, commit, tag, targets: Object.keys(names).sort(), sha256: '1'.repeat(64),
  web_implementations: subset, native_implementations_sha256: nativeImplementationsDigest(implementations)};
const rows: RuntimeCoreRelease[] = Object.entries(names).map(([target, platform]) => ({
  plugin_id: plugin, release_tag: tag, version, repo, abi: 'shinki.emu.native.c.v4', license: 'MIT',
  identity: {adapter: {repo, commit, branch: 'shinki'}, release_sequence: 12,
    upstream: {repo: 'https://github.com/example/multi', commit: 'f'.repeat(40), ref_name: 'main', ref_kind: 'branch'}},
  sha256: platform === 'web-wasm32' ? pin.sha256 : '2'.repeat(64), platform, size: 42,
  url: repo + '/releases/download/' + tag + '/' + platform + '.zip',
  runtime: {target, display_name: 'Multi', android_context: target.endsWith('-android') ? 'required' : 'optional',
    implementations: platform === 'web-wasm32' ? subset : implementations},
}));

function inventory(): Parameters<typeof applyWebReleases>[0] {
  return {cores: [], matrix: [{plugin_id: plugin, repo, family: 'Multi', core: 'Multi', release: null,
    identity: null, upstream: null, adapter_branch: null, revision: null, revision_repo: null,
    version: null, license: 'MIT', publish_blocked: null,
    logical_cores: implementations.slice(0, 32).map(i => ({
      id: i.plugin_id, family_id: i.family_id, family_name: 'Engine ' + i.family_id.split('-')[1],
    })),
    targets: ['aarch64-apple-ios','aarch64-unknown-linux-ohos'].map(target => ({
      target, status: 'blocked', reason: 'pending assembly',
    }))}]};
}

test('a reviewed Web subset preserves all native implementations and independent signed inputs', () => {
  for (const batch of [rows, [...rows].reverse()]) {
    const site = inventory();
    // A previous signed build cannot establish current assembly support.
    site.matrix[0].targets[0].status = 'supported';
    applyWebReleases(site, batch, {[plugin]: pin});
    const core = site.matrix[0];
    assert.equal(core.logical_cores.length, 34);
    assert.equal(core.logical_cores[33].id, 'engine-33');
    assert.equal(webScopeLabel(core), 'Engine 1');
    assert.deepEqual(core.web_scope?.implementations, subset);
    assert.equal(site.web_builds?.length, 1);
    assert.equal(site.cores.length, 7);
    for (const row of site.cores)
      assert.deepEqual(row.implementations, row.platform === 'web-wasm32' ? subset : implementations);
    assert.equal(core.targets.filter(t => t.status === 'supported').length, 6);
    assert.equal(assemblyCores(site.matrix).length, 0);
    const assets = ['ios-aarch64','ohos-aarch64'].map(platform => ({
      name: 'shinki-emu-core-multi-' + version + '-' + platform + '.zip', digest: 'sha256:' + '9'.repeat(64),
    }));
    applyNativeAssets(site.matrix, {[plugin]: {repo, tag, assets}});
    assert.deepEqual(assemblyCores(site.matrix).map(item => item.platform), ['ios','ohos']);
    assert.equal(core.logical_cores.length, 34);
    assert.equal(core.targets.length, 8);
    assert.throws(() => applyNativeAssets(site.matrix, {[plugin]: {repo, tag: '1.2.3-shinki-11', assets}}));
    assert.throws(() => applyNativeAssets(site.matrix, {[plugin]: {repo, tag,
      assets: [{...assets[0], name: assets[0].name.replace(version, 'unrelated')}]}}));
  }
});

test('scope must be exact, sorted, nonempty, strict, tied to one producer and the native family pairs', () => {
  const reject = (batch: RuntimeCoreRelease[], change: Partial<typeof pin> = {}) =>
    assert.throws(() => applyWebReleases(inventory(), batch, {[plugin]: {...pin, ...change}}), /Invalid reviewed/);
  reject(rows, {web_implementations: undefined});
  reject(rows, {native_implementations_sha256: undefined});
  reject(rows, {native_implementations_sha256: '0'.repeat(64)});
  reject(rows, {web_implementations: [implementations[2]]});
  reject(rows, {commit: 'c'.repeat(40)});
  reject(rows, {sha256: '3'.repeat(64)});
  reject(rows.slice(0, -1));
  reject([...rows, rows[0]]);
  const [web, win, ...others] = rows;
  for (const list of [[], implementations, [subset[0], subset[0]], [implementations[2], implementations[0]],
    [{...subset[0], family_id: 'unrelated'}], [{...subset[0], plugin_id: 'foreign'}]]) {
    reject([{...web, runtime: {...web.runtime, implementations: list}}, win, ...others], {web_implementations: list});
  }
  reject([{...web, runtime: {...web.runtime, display_name: 'renamed'}}, win, ...others]);
  reject([web, {...win, runtime: {...win.runtime, implementations: subset}}, ...others]);
  reject([web, win, ...others.map(r => ({...r, runtime: {...r.runtime, implementations: implementations.slice(1)}}))]);
  assert.throws(() => mergeCatalogInventory({...inventory(), recognized_engines: []}, rows), /unpinned/);
  const site = inventory();
  site.matrix.push({...site.matrix[0], plugin_id: 'other'});
  assert.throws(() => applyWebReleases(site, rows, {[plugin]: pin}), /Invalid reviewed/);
});

test('every nonempty proper Web subset size is supported without truncating native engines', () => {
  const [web, ...native] = rows;
  for (let size = 1; size < implementations.length; size++) {
    // Select across the entire list, including engines missing from the old Manager recipe.
    const picked = new Set(Array.from({length: size}, (_, i) => (i * 13 + 33) % implementations.length));
    const selected = implementations.filter((_, i) => picked.has(i));
    const browser = {...web, runtime: {...web.runtime, implementations: selected}};
    const site = inventory();
    applyWebReleases(site, [...native, browser], {[plugin]: {...pin, web_implementations: selected}});
    const core = site.matrix[0];
    assert.deepEqual(core.web_scope?.implementations, selected);
    assert.equal(webScopeLabel(core)?.split(', ').length, size);
    assert.equal(core.logical_cores.length, implementations.length);
    assert.ok(site.cores.every(row => row.implementations?.length ===
      (row.platform === 'web-wasm32' ? size : implementations.length)));
  }
});
