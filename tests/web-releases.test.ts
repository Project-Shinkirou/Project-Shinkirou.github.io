import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyWebReleases } from '../src/lib/web-releases.ts';
import { integrations } from '../src/lib/integrations.ts';
import type { RuntimeCoreRelease } from '../src/lib/site-data.ts';

const platforms: Record<string, string> = {
  'x86_64-pc-windows-msvc': 'windows-x86_64',
  'x86_64-unknown-linux-gnu': 'linux-x86_64',
  'wasm32-unknown-emscripten': 'web-wasm32',
  'aarch64-linux-android': 'android-aarch64',
};
const pins: Parameters<typeof applyWebReleases>[2] = JSON.parse(
  readFileSync(new URL('../build/web-producers.json', import.meta.url), 'utf8'));

for (const id of ['shinki-emu-xsystem35', 'yuka-rs']) {
  test(id + ' exposes only its reviewed 0.1.0 packages and original upstream', () => {
    const pin = pins[id];
    const base = pin.legacy_fork!;
    const rows: RuntimeCoreRelease[] = Object.entries(base.assets).map(([target, asset]) => ({
      plugin_id: id, repo: pin.repo, release_tag: pin.tag, version: pin.tag, abi: 'shinki.emu.native.c.v4',
      identity: null, platform: platforms[target], size: asset.size, sha256: asset.sha256, license: base.license,
      url: pin.repo + '/releases/download/' + pin.tag + '/' + asset.name,
      runtime: {target, android_context: 'optional', display_name: pin.core!,
        implementations: [{plugin_id: id, family_id: pin.family_id!}]},
    }));
    const apply = (input: RuntimeCoreRelease[]) => {
      const site: Parameters<typeof applyWebReleases>[0] = {matrix: [], cores: []};
      applyWebReleases(site, input, {[id]: pin});
      return site;
    };
    const site = apply(rows);
    assert.ok(!integrations.some(core => core.plugin_id === id));
    assert.equal(site.cores.length, id === 'yuka-rs' ? 4 : 3);
    assert.equal(site.matrix[0].upstream, base.upstream);
    assert.equal(site.matrix[0].release?.tag, '0.1.0');
    assert.equal(site.matrix[0].engineKey, pin.family_id);
    assert.equal(site.web_builds?.[0].target, 'wasm32-unknown-emscripten');
    assert.equal(site.matrix[0].targets.some(t => t.target === 'aarch64-linux-android'), id === 'yuka-rs');
    assert.throws(() => apply(rows.slice(1)), /Invalid reviewed release/);
    for (const change of [{size: 0}, {url: pin.repo + '/other.zip'}, {sha256: 'b'.repeat(64)}]) {
      assert.throws(() => apply(rows.map(row => row.platform === 'linux-x86_64' ? {...row, ...change} : row)),
        /Invalid reviewed release/);
    }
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
