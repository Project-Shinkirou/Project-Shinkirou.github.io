import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogInventory } from '../src/lib/catalog-inventory.ts';
import { checkCoreCatalogVersions, parseCurrentReports, type RuntimeCoreRelease } from '../src/lib/site-data.ts';

function inventory(): Parameters<typeof mergeCatalogInventory>[0] {
  return { core_titles: {
    'shinki.emu.kid-engine': 'Shinki KID Engine', 'shinki.emu.luca': 'Shinki LUCA System',
    'shinki.emu.flyingshine-dsf': 'Shinki FlyingShine DSF', 'shinki.emu.ig-engine': 'Shinki IG Engine',
    'shinki.emu.hunex-ps': 'Shinki HuneX PS',
  }, matrix: [], cores: [], recognized_engines: [
    {id: 'kid-engine', label: 'KID Engine'},
    {id: 'luca-system', label: 'LucaSystem'},
    {id: 'system-epsilon', label: 'System Epsilon'},
    {id: 'system-omega', label: 'System Omega'},
  ] };
}

function row(name: string, version = '0.1.0', target = 'x86_64-pc-windows-msvc', platform = 'windows-x86_64'): RuntimeCoreRelease {
  const plugin_id = 'shinki.emu.' + name;
  const repo = 'https://github.com/Project-Shinkirou/shinki-emu-' + name;
  return {plugin_id, version, release_tag: version, repo, identity: null, platform, license: 'GPL-3.0-only',
    abi: 'shinki.emu.native.c.v4', sha256: 'a'.repeat(64), size: 123, url: repo + '/releases/download/' + version + '/core.zip',
    runtime: {target, display_name: name, android_context: 'optional', implementations: [{plugin_id, family_id: name}]}};
}

test('verified standalone targets override stale recipe blocks without granting assembly platforms', () => {
  const site = inventory();
  const id = 'example-fork';
  const repo = 'https://github.com/Project-Shinkirou/' + id;
  const identity = {
    adapter: {repo, branch: 'shinki', commit: 'a'.repeat(40)}, release_sequence: 1,
    upstream: {repo: 'https://github.com/example/engine', ref_name: 'main',
      ref_kind: 'branch' as const, commit: 'b'.repeat(40)},
  };
  const android = 'aarch64-linux-android';
  const ios = 'aarch64-apple-ios';
  site.matrix.push({plugin_id: id, core: 'Example', family: 'Example', repo,
    revision_repo: repo, revision: identity.adapter.commit, identity,
    upstream: identity.upstream.repo, adapter_branch: 'shinki', release: null,
    logical_cores: [], publish_blocked: null, version: 'old', license: 'MIT',
    targets: [android, ios].map(target => ({target, status: 'blocked', reason: 'old recipe'}))});
  const next = {...identity, release_sequence: 2, adapter: {...identity.adapter, commit: 'c'.repeat(40)}};
  const pack = {...row('example', '1.0.0', android, 'android-aarch64'), plugin_id: id,
    repo, identity: next, release_tag: '1.0.0-shinki-2'};
  // A correction may use a lower upstream version with a newer adapter sequence.
  const stale = {...pack, identity, version: '1.1.0', release_tag: '1.1.0-shinki-1'};
  mergeCatalogInventory(site, [stale, pack]);
  assert.equal(site.matrix[0].revision, next.adapter.commit);
  assert.deepEqual(site.matrix[0].targets, [
    {target: android, status: 'supported', reason: null},
    {target: ios, status: 'blocked', reason: 'old recipe'},
  ]);
  mergeCatalogInventory(site, [stale]);
  assert.equal(site.matrix[0].revision, next.adapter.commit);
  assert.equal(site.cores.length, 2);
  assert.throws(() => mergeCatalogInventory(site, [{...pack, repo: repo + '-wrong'}]), /Unexpected fork/);
});

test('catalog-only cores use the newest release platforms and retain older downloads', () => {
  const site = inventory();
  mergeCatalogInventory(site, [row('kid-engine', '0.1.9'),
    row('kid-engine', '0.1.10', 'x86_64-unknown-linux-gnu', 'linux-x86_64'),
    row('kid-engine', '0.1.10', 'wasm32-unknown-unknown', 'web-wasm32')]);
  assert.equal(site.cores.length, 3);
  const [kid] = site.matrix;
  assert.equal(kid.core, 'Shinki KID Engine');
  assert.equal(kid.family, 'KID Engine');
  assert.equal(kid.release?.tag, '0.1.10');
  assert.deepEqual(kid.targets.map(t => t.target), ['x86_64-unknown-linux-gnu']);
  assert.equal(site.web_builds?.[0].plugin_id, kid.plugin_id);
});

test('a native report must match an implementation, version and platform on one release', () => {
  const pack = row('sample');
  pack.runtime.implementations = [{plugin_id: 'sample.logical', family_id: 'example'}];
  const report = {vn_id: 'v1', release_id: 'r2', emulator: 'sample.logical', emulator_version: '0.1.0',
    manager_version: '0.8.2', platform: 'windows', architecture: 'x86_64', variant: 'desktop',
    status: 'flawed', updated_at_unix_ms: 1};
  const parse = (change: Partial<typeof report>) => parseCurrentReports({
    schema: 'shinki.emu.compatibility.v5', generated_at_unix_ms: 1, entries: [{...report, ...change}],
  }, [pack]);
  assert.equal(parse({}).length, 1);
  assert.equal(parse({emulator: pack.plugin_id}).length, 1);
  assert.throws(() => parse({emulator: 'other.logical'}), /unknown core/);
  assert.throws(() => parse({emulator_version: '0.2.0'}), /no matching release/);
  assert.throws(() => parse({platform: 'linux'}), /no matching release/);
});

test('a standalone LUCA release links its catalog ID to the detected engine family', () => {
  const site = inventory();
  const luca = row('luca');
  luca.runtime.display_name = 'LUCA System';
  luca.runtime.implementations = [{plugin_id: luca.plugin_id, family_id: 'luca-system'}];
  mergeCatalogInventory(site, [luca]);
  const [core] = site.matrix;
  assert.equal(core.core, 'Shinki LUCA System');
  assert.equal(core.engineKey, 'luca-system');
  assert.equal(core.family, 'LucaSystem');
  assert.equal(core.release?.repo, 'https://github.com/Project-Shinkirou/shinki-emu-luca');
  assert.equal(site.cores.length, 1);
  assert.equal(site.cores[0].url, luca.url);
});

test('refresh existing inventory and expose both logical IG engines under one producer', () => {
  const site = inventory();
  mergeCatalogInventory(site, [row('flyingshine-dsf')]);
  const ig = row('ig-engine');
  ig.runtime.implementations = ['system-epsilon', 'system-omega'].map(family_id =>
    ({plugin_id: 'shinki.emu.' + family_id, family_id}));
  mergeCatalogInventory(site, [row('flyingshine-dsf', '0.1.1'), ig, row('hunex-ps')]);
  assert.equal(site.matrix.length, 3);
  assert.equal(site.matrix[0].core, 'Shinki FlyingShine DSF');
  assert.equal(site.matrix[0].version, '0.1.1');
  assert.deepEqual(site.matrix.find(c => c.core === 'Shinki IG Engine')?.logical_cores.map(c => c.family_name),
    ['System Epsilon', 'System Omega']);
  assert.ok(site.matrix.some(c => c.core === 'Shinki HuneX PS'));
});

test('reject mismatched producers, tags and conflicting multi-target descriptors', () => {
  const kid = row('kid-engine');
  assert.throws(() => mergeCatalogInventory(inventory(), [{...kid, repo: row('hunex-ps').repo}]), /Invalid first-party/);
  assert.throws(() => mergeCatalogInventory(inventory(), [{...kid, release_tag: '0.0.1'}]), /Invalid first-party/);
  assert.throws(() => mergeCatalogInventory(inventory(), [kid, {...kid, license: 'other'}]), /Inconsistent/);
});

test('retired Leaf downloads are removed without removing the new fork or its source revision', () => {
  const site = inventory();
  const id = 'whitealbum2-Android';
  const repo = 'https://github.com/Project-Shinkirou/' + id;
  site.matrix.push({core: id, plugin_id: id, family: 'Leaf', repo, license: 'LicenseRef-WA2',
    targets: [{target: 'x86_64-pc-windows-msvc', status: 'supported', reason: null}],
    version: 'source label', revision: 'a'.repeat(40), revision_repo: repo, upstream: null, release: null,
    adapter_branch: 'shinki', logical_cores: [], identity: null, publish_blocked: null});
  site.cores.push({...row('leaf'), plugin_id: id, repo: 'https://github.com/Project-Shinkirou/shinki-leaf',
    display_name: 'Leaf', family_name: 'Leaf'});
  mergeCatalogInventory(site, []);
  assert.deepEqual(site.cores, []);
  assert.equal(site.matrix[0].targets.length, 0);
  assert.equal(site.matrix[0].repo, repo);
  assert.equal(site.matrix[0].revision, 'a'.repeat(40));
  const pkg = row('leaf');
  const identity = {
    adapter: {repo, branch: 'shinki', commit: 'b'.repeat(40)}, release_sequence: 8,
    upstream: {repo: 'https://github.com/dorakyuraduang/whitealbum2-Android',
      ref_name: 'main', ref_kind: 'branch' as const, commit: 'c'.repeat(40)},
  };
  mergeCatalogInventory(site, [{...pkg, plugin_id: id, repo, identity}]);
  assert.equal(site.matrix[0].revision, identity.adapter.commit);
  assert.deepEqual(site.matrix[0].targets.map(t => t.target), ['x86_64-pc-windows-msvc']);
  assert.equal(site.cores.length, 1);
});

test('a verified fork release replaces its candidate and retains logical engines', () => {
  const site = inventory();
  const repo = 'https://github.com/Project-Shinkirou/VNRevival';
  const pkg = row('demo');
  const release = {...pkg, repo, plugin_id:'VNRevival', release_tag: '1.1.0-shinki-1',
    runtime: {...pkg.runtime, implementations: [{plugin_id:'shinki.overflow-adv2.vnr', family_id:'overflow-adv2'}]},
    identity: {adapter:{repo, branch:'shinki', commit:'b'.repeat(40)}, release_sequence:1,
      upstream:{repo:'https://github.com/Yamato6/VNRevival', ref_name:'main', ref_kind:'branch' as const, commit:'a'.repeat(40)}}};
  mergeCatalogInventory(site, [release]);
  assert.equal(site.matrix[0].candidatePlatforms, undefined);
  checkCoreCatalogVersions(site.matrix, site.cores);
  assert.equal(site.matrix[0].logical_cores[0].family_name, 'Overflow ADV2');
  assert.equal(site.cores.length, 1);
  assert.throws(() => mergeCatalogInventory(inventory(), [{...release, repo:repo+'-wrong'}]), /Invalid integrated/);
});

test('integrated forks follow adapter sequence across a corrected upstream version', () => {
  const site = inventory();
  const id = 'mahoyo-steam-android-port';
  const repo = 'https://github.com/Project-Shinkirou/' + id;
  function release(tag: string, sequence: number, target: string, platform: string): RuntimeCoreRelease {
    const pkg = row('mahoyo', tag, target, platform);
    return {...pkg, repo, plugin_id: id, release_tag: tag,
      runtime: {...pkg.runtime, implementations: [{plugin_id: id, family_id: 'hunex-gge'}]},
      identity: {adapter: {repo, branch: 'shinki', commit: String(sequence).repeat(40)},
        release_sequence: sequence, upstream: {
          repo: 'https://github.com/david419kr/mahoyo-steam-android-port',
          ref_kind: 'branch', ref_name: 'main', commit: 'a'.repeat(40),
        }}};
  }
  mergeCatalogInventory(site, [
    release('0.6.17-shinki-1', 1, 'aarch64-linux-android', 'android-aarch64'),
    release('0.6.16-shinki-2', 2, 'aarch64-linux-android', 'android-aarch64'),
    release('0.6.16-shinki-2', 2, 'x86_64-unknown-linux-gnu', 'linux-x86_64'),
  ]);
  assert.equal(site.matrix[0].identity?.release_sequence, 2);
  assert.equal(site.matrix[0].targets.length, 2);
  assert.equal(site.cores.length, 3);
});
