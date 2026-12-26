import type { MatrixCore } from './site-data.ts';

type Pin = { repo: string; tag: string; assets: { name: string; digest: string; tag?: string }[] };
const validTag = /^(?:\d+\.\d+\.\d+(?:-shinki-\d+)?|snapshot-[a-f0-9]{12}-shinki-[1-9]\d*)$/;
const triples = {
  'macos-aarch64': 'aarch64-apple-darwin',
  'macos-x86_64': 'x86_64-apple-darwin',
  'ios-aarch64': 'aarch64-apple-ios',
  'ohos-aarch64': 'aarch64-unknown-linux-ohos',
  'ohos-x86_64': 'x86_64-unknown-linux-ohos',
  'android-aarch64': 'aarch64-linux-android',
  'android-x86_64': 'x86_64-linux-android',
  'linux-x86_64': 'x86_64-unknown-linux-gnu',
};

// Assembly ZIPs are separate from the runtime catalog and the zero-core Manager.
export function applyNativeAssets(matrix: Pick<MatrixCore, 'plugin_id' | 'repo' | 'targets' | 'native_assets' | 'web_scope'>[], pins: Record<string, Pin>) {
  for (const [id, pin] of Object.entries(pins)) {
    const core = matrix.find(row => row.plugin_id === id);
    if (!core || core.repo !== pin.repo || !validTag.test(pin.tag))
      throw new Error('Unexpected native release for ' + id);
    const seen = new Set<string>();
    core.native_assets = pin.assets.map(({name, digest, tag = pin.tag}) => {
      const pair = Object.entries(triples).find(([key]) => name.endsWith('-' + key + '.zip'));
      if (!validTag.test(tag) || !pair || seen.has(pair[0]) || !/^sha256:[a-f0-9]{64}$/.test(digest) ||
          !/^[a-z0-9._-]+$/.test(name) || !name.startsWith('shinki-emu-core-' + id.toLowerCase().replaceAll('.', '-').replaceAll('_', '-') + '-'))
        throw new Error('Invalid native ZIP ' + name);
      const [platform, target] = pair;
      if (core.web_scope && (platform.startsWith('ios-') || platform.startsWith('ohos-'))) {
        const slug = id.toLowerCase().replaceAll('.', '-').replaceAll('_', '-');
        if (tag !== core.web_scope.release_tag ||
            name !== `shinki-emu-core-${slug}-${core.web_scope.version}-${platform}.zip`)
          throw new Error('Signed input differs from reviewed native release for ' + id);
      }
      seen.add(platform);
      const previous = core.targets.find(row => row.target === target);
      if (previous) { previous.status = 'supported'; previous.reason = null; }
      else core.targets.push({target, status: 'supported', reason: null});
      return { platform, digest, tag, url: pin.repo + '/releases/download/' + tag + '/' + name };
    });
  }
}
