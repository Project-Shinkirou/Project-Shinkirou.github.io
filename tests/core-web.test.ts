import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { webBuilds } from '../scripts/core-web.ts';
import type { MatrixCore } from '../src/lib/site-data.ts';

const repo = 'https://github.com/Project-Shinkirou/shinki-emu-lucifen';
const target = 'wasm32-unknown-emscripten';
const plugin_id = 'shinki.emu.lucifen';
const matrix = [{ repo, plugin_id, family: 'Lucifen' }] as MatrixCore[];
function fixture(plan = target, id = plugin_id, triple = target): typeof fetch {
  return async url => {
    assert.match(String(url), /shinki-emu-lucifen\/[a-f0-9]{40}\//);
    return Response.json(String(url).endsWith('/.shinki/web-target.json')
      ? { target: plan, descriptor: 'web/web.json' }
      : { target: triple, plugin_id: id, family_id: 'lucifen' });
  };
}

test('only a matching pinned producer declares a build target, never a package', async () => {
  const builds = await webBuilds(matrix, fixture());
  assert.deepEqual(builds.map(({ commit, ...row }) => row), [{ plugin_id, target }]);
  await assert.rejects(webBuilds(matrix, fixture('wasm32-unknown-unknown')), /Invalid Web target/);
  await assert.rejects(webBuilds(matrix, fixture(target, 'kirikiroid2-web')), /Mismatched/);
  await assert.rejects(webBuilds(matrix, fixture(target, plugin_id, 'native')), /Mismatched/);
  await assert.rejects(webBuilds([], fixture()), /Mismatched/);
  await assert.rejects(webBuilds(matrix, async () => new Response(null, {status: 404})), /404/);
});
