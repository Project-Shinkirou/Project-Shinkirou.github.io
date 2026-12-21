// Offline verification for a pinned legacy runtime checkout.
import { parse as parseToml } from 'smol-toml';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { parseIndex, parseCoreRepositoryV2, parseCompatibility, parsePatches, parsePatchesV2 } from '../src/lib/site-data.ts';

const [snapshot, expected, coresToml, archivedIndex] = process.argv.slice(2);
const raw = readFileSync(join(snapshot, 'index.json'));
const index = parseIndex(JSON.parse(raw));
assert.equal(index.source_commit, expected);
if (archivedIndex) assert.deepEqual(raw, readFileSync(archivedIndex));
const data = new Map();
for (const file of index.files) {
  const bytes = readFileSync(join(snapshot, file.path));
  assert.equal(bytes.length, file.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256);
  data.set(file.path, bytes);
}
const json = (file) => JSON.parse(data.get(file));
const rows = parseCoreRepositoryV2(json('cores.json'));
const plugins = new Set(rows.flatMap((r) => [r.plugin_id, ...r.runtime.implementations.map((i) => i.plugin_id)]));
for (const core of parseToml(readFileSync(coresToml, 'utf8')).cores) {
  plugins.add(core.id);
  for (const logical of core.logical_cores ?? []) plugins.add(logical.id);
}
const reports = parseCompatibility(json('compatibility-v5.json'), plugins);
assert.ok(reports.every((r) => r.platform !== 'web'));
parsePatches(json('patches.json'), plugins);
parsePatchesV2(json('patches-v2.json'), plugins);
console.log(JSON.stringify({commit: expected, files: data.size, runtime: rows.length, reports: reports.length}));
