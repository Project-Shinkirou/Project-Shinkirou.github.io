import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyWebReleases } from '../src/lib/web-releases.ts';
import type { RuntimeCoreRelease } from '../src/lib/site-data.ts';

const platforms: Record<string, string> = {
  'x86_64-pc-windows-msvc': 'windows-x86_64',
  'x86_64-unknown-linux-gnu': 'linux-x86_64',
  'wasm32-unknown-emscripten': 'web-wasm32',
  'aarch64-linux-android': 'android-aarch64',
};
const pins: Parameters<typeof applyWebReleases>[2] = JSON.parse(
  readFileSync(new URL('../build/web-producers.json', import.meta.url), 'utf8'));

for (const [id, upstream] of [
  ['shinki-emu-xsystem35', 'kichikuou/xsystem35-sdl2'], ['yuka-rs', 'kesmeey/YUka-Rs'],
] as const) {
  test(id + ' promotes the reviewed fork release with both Android ABIs and a single Web build', () => {
    const pin = pins[id];
    const names: Record<string, string> = {...platforms, 'x86_64-linux-android': 'android-x86_64',
      'aarch64-apple-darwin': 'macos-aarch64', 'x86_64-apple-darwin': 'macos-x86_64'};
    const identity = {
      upstream: {repo: 'https://github.com/' + upstream, ref_kind: 'branch' as const,
        ref_name: 'main', commit: 'a'.repeat(40)},
      adapter: {repo: pin.repo, branch: 'shinki', commit: pin.commit}, release_sequence: 1,
    };
    const rows: RuntimeCoreRelease[] = pin.targets.map(target => ({
      plugin_id: id, repo: pin.repo, release_tag: pin.tag, version: 'branch-main-' + 'a'.repeat(64),
      abi: 'shinki.emu.native.c.v4', identity, platform: names[target], size: 100,
      sha256: names[target] === 'web-wasm32' ? pin.sha256 : 'b'.repeat(64), license: 'GPL-3.0-only',
      url: pin.repo + '/releases/download/' + pin.tag + '/' + target + '.zip',
      runtime: {target, android_context: 'optional', display_name: pin.core!,
        implementations: [{plugin_id: id, family_id: pin.family_id!}]},
    }));
    const apply = (input: RuntimeCoreRelease[]) => {
      const site: Parameters<typeof applyWebReleases>[0] = {matrix: [], cores: []};
      applyWebReleases(site, input, {[id]: pin});
      return site;
    };
    const site = apply([...rows, {...rows[0], identity: null, release_tag: '0.1.0', version: '0.1.0'}]);
    const expected = ['android-aarch64', 'android-x86_64', 'linux-x86_64', 'web-wasm32', 'windows-x86_64'];
    if (id === 'shinki-emu-xsystem35') expected.push('macos-aarch64', 'macos-x86_64');
    assert.deepEqual(site.cores.map(r => r.platform).sort(), expected.sort());
    assert.equal(site.matrix[0].upstream, identity.upstream.repo);
    assert.equal(site.matrix[0].revision, pin.commit);
    assert.equal(site.web_builds?.length, 1);
    assert.throws(() => apply(rows.filter(r => r.platform !== 'android-x86_64')), /Invalid reviewed/);
    assert.throws(() => apply(rows.map(r => ({...r, identity: null}))), /Invalid reviewed/);
    assert.throws(() => apply(rows.map(r => ({...r, sha256: 'f'.repeat(64)}))), /Invalid reviewed/);
  });
}

for (const [id, family, sequence] of [
  ['siglus_rs', 'siglus', 12], ['rfvp', 'fvp', 8], ['sena-rs', 'softpal', 6],
] as const) {
  test(id + ' adds Web to the existing core and keeps every native architecture', () => {
    const pin = pins[id];
    const names: Record<string, string> = {...platforms, 'aarch64-apple-darwin': 'macos-aarch64',
      'x86_64-apple-darwin': 'macos-x86_64', 'x86_64-linux-android': 'android-x86_64',
      'wasm32-unknown-unknown': 'web-wasm32'};
    const identity = {
      upstream: {repo: 'https://github.com/xmoezzz/' + id, ref_kind: 'branch' as const,
        ref_name: 'main', commit: 'a'.repeat(40)},
      adapter: {repo: pin.repo, branch: 'shinki', commit: pin.commit}, release_sequence: sequence,
    };
    const rows: RuntimeCoreRelease[] = pin.targets.map(target => ({
      plugin_id: id, repo: pin.repo, release_tag: pin.tag, version: 'branch-main-' + 'b'.repeat(64),
      abi: 'shinki.emu.native.c.v4', identity, platform: names[target], size: 100,
      sha256: names[target] === 'web-wasm32' ? pin.sha256 : 'c'.repeat(64), license: 'MPL-2.0',
      url: pin.repo + '/releases/download/' + pin.tag + '/' + target + '.zip',
      runtime: {target, android_context: 'optional', display_name: id,
        implementations: [{plugin_id: id, family_id: family}]},
    }));
    const apply = (input: RuntimeCoreRelease[]) => {
      const site: Parameters<typeof applyWebReleases>[0] = {matrix: [{
        plugin_id: id, core: id, family, repo: pin.repo, release: null,
        logical_cores: [], license: 'MPL-2.0', version: null, revision: null, revision_repo: null,
        identity: null, upstream: null, adapter_branch: null, publish_blocked: null,
        targets: rows.filter(row => row.platform !== 'web-wasm32')
          .map(row => id === 'sena-rs' && row.platform.startsWith('android-')
            ? {target: row.runtime.target, status: 'blocked', reason: 'old build recipe'}
            : {target: row.runtime.target, status: 'supported', reason: null}),
      }], cores: []};
      applyWebReleases(site, input, {[id]: pin});
      return site;
    };
    const site = apply(rows);
    assert.equal(site.matrix.length, 1);
    assert.equal(site.matrix[0].targets.length, 6);
    assert.ok(site.matrix[0].targets.every(t => t.status === 'supported' && t.reason === null));
    assert.deepEqual(site.web_builds, [{plugin_id: id, target: 'wasm32-unknown-unknown', commit: pin.commit}]);
    assert.throws(() => apply(rows.filter(row => row.platform !== 'macos-x86_64')), /Invalid reviewed/);
    assert.throws(() => apply(rows.map(row => ({...row, identity: {...identity,
      adapter: {...identity.adapter, commit: 'd'.repeat(40)}}}))), /Invalid reviewed/);
  });
}

test('Musica Web 0.1.2 leaves all six native downloads on 0.1.1', () => {
  const id = 'shinki.emu.musica';
  const pin = pins[id];
  const names: Record<string, string> = {...platforms, 'aarch64-apple-darwin': 'macos-aarch64',
    'x86_64-apple-darwin': 'macos-x86_64', 'x86_64-linux-android': 'android-x86_64'};
  const rows = pin.targets.map(target => {
    const web = names[target] === 'web-wasm32';
    const version = web ? '0.1.2' : '0.1.1';
    return {plugin_id: id, version, release_tag: version, repo: pin.repo, platform: names[target],
      sha256: web ? pin.sha256 : '1'.repeat(64), identity: null, license: 'MIT OR Apache-2.0',
      runtime: {target, display_name: 'Shinki Musica', android_context: 'optional',
        implementations: [{plugin_id: id, family_id: 'musica'}]}};
  }) as RuntimeCoreRelease[];
  const apply = (input: RuntimeCoreRelease[]) => {
    const site: Parameters<typeof applyWebReleases>[0] = {matrix: [], cores: []};
    applyWebReleases(site, input, {[id]: pin});
    return site.cores;
  };
  const releases = apply(rows);
  assert.equal(releases.filter(r => r.version === '0.1.1').length, 6);
  assert.deepEqual(releases.filter(r => r.version === '0.1.2').map(r => r.platform), ['web-wasm32']);
  assert.throws(() => apply(rows.filter(r => r.platform !== 'web-wasm32')));
  assert.throws(() => apply(rows.map(r => ({...r, version: '0.1.2'}))));
});
