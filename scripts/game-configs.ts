import { createHash } from 'node:crypto';
import { parse as parseToml } from 'smol-toml';
import { DataError, type IndexedFile } from '../src/lib/site-data.ts';

/** Only the reviewed per-edition configuration may enter the public v3 snapshot. */
export function addGameConfigs(
  files: Map<string, Buffer>,
  entries: IndexedFile[],
  plugins: ReadonlySet<string>,
  read: (name: string) => Buffer,
): void {
  for (const entry of entries) {
    if (!entry.path.startsWith('resources/')) continue;
    const match = /^resources\/v[0-9]{1,63}\/r[0-9]{1,63}\/([A-Za-z0-9._-]{1,128})\/config\.toml$/.exec(entry.path);
    if (!match || !plugins.has(match[1]) || entry.size < 1 || entry.size > 1024 * 1024) {
      throw new DataError(entry.path, 'invalid game configuration entry');
    }
    const bytes = read(entry.path);
    if (bytes.length !== entry.size || createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      throw new DataError(entry.path, 'game configuration contents do not match index');
    }
    if (!Object.keys(parseToml(new TextDecoder('utf-8', { fatal: true }).decode(bytes))).length) {
      throw new DataError(entry.path, 'empty game configuration');
    }
    files.set(entry.path, bytes);
  }
}
