// Print the scoped fields for review. This does not edit the active release inventory.
import { readFileSync } from 'node:fs';
import { parseCoreRepositoryV3 } from '../src/lib/site-data.ts';
import { applyWebReleases, nativeImplementationsDigest } from '../src/lib/web-releases.ts';

const [path, plugin, tag] = process.argv.slice(2);
if (!path || !plugin || !tag) throw new Error('Expected staged v3/cores.json, package ID and tag');
const catalog = JSON.parse(readFileSync(path, 'utf8'));
const rows = parseCoreRepositoryV3(catalog);
const batch = rows.filter(row => row.plugin_id === plugin && row.release_tag === tag);
const index = rows.findIndex(row => batch.includes(row) && row.platform === 'web-wasm32');
const web = rows[index];
const native = batch.find(row => row.platform === 'windows-x86_64');
if (!web?.identity || !native) throw new Error('Missing joint fork release');
const pin = {
  repo: web.repo, tag, commit: web.identity.adapter.commit, sha256: web.sha256,
  variant: catalog.entries[index].variant, targets: batch.map(row => row.runtime.target).sort(),
  web_implementations: web.runtime.implementations,
  native_implementations_sha256: nativeImplementationsDigest(native.runtime.implementations),
};
applyWebReleases({matrix: [], cores: []}, batch, {[plugin]: {...pin, family: native.runtime.display_name}});
console.log(JSON.stringify({[plugin]: pin}, null, 2));
