import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addGameConfigs } from '../scripts/game-configs.ts';

const path = 'resources/v1/r2/example/config.toml';
const game = new Set(['example']);
const bytes = Buffer.from('canvas = [800, 600]\n');
const entry = { path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };

test('game configuration is optional and preserves the reviewed bytes', () => {
  const files = new Map<string, Buffer>();
  addGameConfigs(files, [{ ...entry, path: 'cores.json' }], game, () => assert.fail());
  assert.equal(files.size, 0);
  addGameConfigs(files, [entry], game, name => {
    assert.equal(name, path);
    return bytes;
  });
  assert.deepEqual(files.get(path), bytes);
});

test('reject unrelated files, unregistered cores, and corrupted configurations', () => {
  for (const item of [
    { ...entry, path: path.replace('config.toml', 'other.toml') },
    { ...entry, path: path.replace('/r2/', '/unknown/') },
    { ...entry, path: path.replace('/example/', '/unknown/') },
    { ...entry, size: 1024 * 1024 + 1 },
  ]) {
    assert.throws(() => addGameConfigs(new Map(), [item], game, () => bytes), /invalid game configuration/);
  }
  for (const item of [{ ...entry, size: 1 }, { ...entry, sha256: '0'.repeat(64) }]) {
    assert.throws(() => addGameConfigs(new Map(), [item], game, () => bytes), /do not match/);
  }
});
