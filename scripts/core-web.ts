import type { MatrixCore } from '../src/lib/site-data.ts';

// Only pin producers whose merged release plan consumes .shinki/web-target.json.
// This inventory has no authority to create a release, download or compatibility report.
const producers = [
  { repo: 'Project-Shinkirou/shinki-emu-lucifen', commit: 'b503f19dda176841cf3f48b057a3c62e27299a48' },
];

export async function webBuilds(matrix: MatrixCore[], read = fetch) {
  return Promise.all(producers.map(async ({ repo, commit }) => {
    const json = async (file: string) => {
      const response = await read(`https://raw.githubusercontent.com/${repo}/${commit}/${file}`, {
        redirect: 'error', signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error(`${repo}/${file}: ${response.status}`);
      return await response.json() as Record<string, unknown>;
    };
    const plan = await json('.shinki/web-target.json');
    if (plan.target !== 'wasm32-unknown-emscripten' || plan.descriptor !== 'web/web.json') {
      throw new Error(`Invalid Web target for ${repo}`);
    }
    const descriptor = await json(plan.descriptor);
    const core = matrix.find(c => c.repo === `https://github.com/${repo}` && c.plugin_id === descriptor.plugin_id);
    if (!core || descriptor.target !== plan.target || descriptor.family_id !== core.family.toLowerCase()) {
      throw new Error(`Mismatched Web descriptor for ${repo}`);
    }
    return { plugin_id: core.plugin_id, target: plan.target, commit };
  }));
}
