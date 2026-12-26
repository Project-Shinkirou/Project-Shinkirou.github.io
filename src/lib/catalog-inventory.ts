import { integrations } from "./integrations.ts";
import { coreIdentityLabel, latestCoreRelease, mergeRuntimeCoreReleases, type MatrixCore, type RuntimeCoreRelease, type SiteData } from './site-data.ts';

// Older release descriptors used the engine family as the package title.
// Ownership is checked against the producer name before accepting a row.
const titles = new Map([
  ['shinki.emu.aquaplus-sdat', 'shinki-emu-aquaplus-sdat'],
  ['shinki.emu.flyingshine-dsf', 'Shinki FlyingShine DSF'],
  ['shinki.emu.kid-engine', 'Shinki KID Engine'],
  ['shinki.emu.hunex-ps', 'Shinki HuneX PS'],
  ['shinki.emu.ig-engine', 'Shinki IG Engine'],
  ['shinki.emu.luca', 'LUCA System'],
]);

type Inventory = Pick<SiteData, 'matrix' | 'cores' | 'recognized_engines' | 'web_builds'>;

export function mergeCatalogInventory(site: Inventory, rows: RuntimeCoreRelease[]) {
  // Scoped packages are handled separately by applyWebReleases with an exact reviewed pin.
  const descriptions = new Map<string, string>();
  for (const row of rows) {
    const key = row.plugin_id + '/' + row.version;
    const implementations = JSON.stringify(row.runtime.implementations);
    if (descriptions.has(key) && descriptions.get(key) !== implementations)
      throw new Error('Inconsistent unpinned release descriptors for ' + key);
    descriptions.set(key, implementations);
  }
  // Manager's build recipes may predate a standalone fork release. Promote
  // actual v3 triples without changing the status of unrelated assembly inputs.
  for (const core of site.matrix) {
    if (!core.identity || core.publish_blocked) continue;
    const own = rows.filter(row => row.plugin_id === core.plugin_id && row.identity !== null);
    if (!own.length) continue;
    if (own.some(row => row.repo !== core.repo || row.identity?.adapter.repo !== core.repo))
      throw new Error('Unexpected fork producer for ' + core.plugin_id);
    const latest = latestCoreRelease(mergeRuntimeCoreReleases([], own, [core]));
    if (!latest?.identity || latest.identity.release_sequence < core.identity.release_sequence) continue;
    const identity = latest.identity;
    const batch = own.filter(row => row.version === latest.version);
    if (batch.some(row => row.identity?.adapter.commit !== identity.adapter.commit ||
        row.license !== latest.license || row.release_tag !== latest.release_tag))
      throw new Error('Inconsistent fork release for ' + core.plugin_id);
    Object.assign(core, {
      version: coreIdentityLabel(identity), identity, adapter_branch: identity.adapter.branch,
      revision: identity.adapter.commit, revision_repo: core.repo, upstream: identity.upstream.repo,
      license: latest.license,
    });
    for (const row of batch) {
      if (row.platform === 'web-wasm32') continue;
      const target = row.runtime.target;
      const entry = core.targets.find(t => t.target === target);
      if (entry) { entry.status = 'supported'; entry.reason = null; }
      else core.targets.push({target, status: 'supported', reason: null});
    }
  }
  // Archived Leaf URLs no longer resolve. Keep the pinned source visible, and
  // advertise platforms only when the new fork has actual catalog packages.
  const leaf = site.matrix.find(core => core.plugin_id === 'whitealbum2-Android');
  if (leaf) {
    site.cores = site.cores.filter(row => row.plugin_id !== leaf.plugin_id);
    const packages = rows.filter(row => row.plugin_id === leaf.plugin_id);
    if (packages.some(row => row.repo !== leaf.repo || row.identity?.adapter.repo !== leaf.repo))
      throw new Error('Unexpected whitealbum2-Android producer');
    const latest = latestCoreRelease(mergeRuntimeCoreReleases([], packages, [leaf]));
    if (latest?.identity) {
      leaf.identity = latest.identity;
      leaf.adapter_branch = latest.identity.adapter.branch;
      leaf.revision = latest.identity.adapter.commit;
      leaf.revision_repo = latest.identity.adapter.repo;
      leaf.upstream = latest.identity.upstream.repo;
      leaf.version = coreIdentityLabel(latest.identity);
      leaf.license = latest.license;
    }
    leaf.targets = packages.filter(row => row.version === latest?.version && row.platform !== 'web-wasm32')
      .map(row => ({target: row.runtime.target, status: 'supported', reason: null}));
  }
  const families = new Map(site.recognized_engines.map(engine => [engine.id, engine.label]));
  // Promote a candidate only when its assigned repository has a verified release.
  for (const candidate of integrations) {
    const id = candidate.plugin_id;
    const own = rows.filter(row => row.plugin_id === id);
    if (!own.length) continue;
    const existing = site.matrix.find(core => core.plugin_id === id);
    if (existing?.publish_blocked || (existing && existing.repo !== candidate.repo) ||
        own.some(row => row.repo !== candidate.repo || row.identity?.adapter.repo !== candidate.repo ||
          (candidate.upstream && row.identity.upstream.repo !== candidate.upstream))) {
      throw new Error('Invalid integrated producer for ' + id);
    }
    const latest = latestCoreRelease(mergeRuntimeCoreReleases([], own, [candidate]))!;
    const batch = own.filter(row => row.version === latest.version);
    const identity = latest.identity!;
    const implementations = batch[0].runtime.implementations;
    if (batch.some(row => row.license !== latest.license ||
        row.identity?.adapter.commit !== identity.adapter.commit ||
        JSON.stringify(row.runtime.implementations) !== JSON.stringify(implementations))) {
      throw new Error('Inconsistent integrated package for ' + id);
    }
    const core: MatrixCore = {
      ...candidate, candidatePlatforms: undefined, version: coreIdentityLabel(identity),
      revision: identity.adapter.commit, revision_repo: candidate.repo,
      identity, adapter_branch: identity.adapter.branch, upstream: identity.upstream.repo,
      license: latest.license,
      targets: batch.filter(row => row.platform !== 'web-wasm32')
        .map(row => ({target: row.runtime.target, status: 'supported', reason: null})),
      logical_cores: implementations.filter(row => row.plugin_id !== id).map(row => ({
        id: row.plugin_id, family_id: row.family_id,
        family_name: families.get(row.family_id) ??
          candidate.logical_cores.find(item => item.id === row.plugin_id)?.family_name ?? row.family_id,
      })),
    };
    for (const row of batch.filter(row => row.platform === 'web-wasm32'))
      (site.web_builds ??= []).push({plugin_id: id, target: row.runtime.target, commit: identity.adapter.commit});
    if (existing) Object.assign(existing, core);
    else site.matrix.push(core);
  }
  for (const [id, title] of titles) {
    const own = rows.filter(row => row.plugin_id === id);
    if (!own.length) continue;
    const repo = 'https://github.com/Project-Shinkirou/' + id.replaceAll('.', '-');
    const existing = site.matrix.find(core => core.plugin_id === id);
    if ((existing && existing.repo !== repo) || own.some(row =>
      row.repo !== repo || row.identity !== null || row.release_tag !== row.version)) {
      throw new Error('Invalid first-party release for ' + id);
    }
    const core: MatrixCore = {
      plugin_id: id, core: title, repo, family: '', license: '', targets: [],
      logical_cores: [], identity: null, upstream: null,
      adapter_branch: null, revision: null, revision_repo: null, version: null,
      release: null, publish_blocked: null,
    };
    if (existing?.publish_blocked) throw new Error('Publication blocked for ' + id);
    const latest = latestCoreRelease(mergeRuntimeCoreReleases([], own, [core]))!;
    const batch = own.filter(row => row.version === latest.version);
    const implementations = batch[0].runtime.implementations;
    if (batch.some(row => row.license !== latest.license ||
        JSON.stringify(row.runtime.implementations) !== JSON.stringify(implementations))) {
      throw new Error('Inconsistent release descriptors for ' + id);
    }
    const engines = implementations.map(({plugin_id, family_id}) => ({
      id: plugin_id, family_id, family_name: families.get(family_id) ?? family_id,
    }));
    core.family = engines.map(engine => engine.family_name).join(' / ');
    core.logical_cores = engines.filter(engine => engine.id !== id);
    if (engines.length === 1) core.engineKey = engines[0].family_id;
    core.license = latest.license;
    core.version = latest.version;
    core.release = { repo, tag: latest.release_tag };
    for (const row of batch) {
      const target = row.runtime.target;
      if (row.platform === 'web-wasm32') {
        (site.web_builds ??= []).push({ plugin_id: id, target, commit: null });
      } else {
        core.targets.push({target, status: 'supported', reason: null});
      }
    }
    if (existing) Object.assign(existing, core);
    else site.matrix.push(core);
  }
  site.cores = mergeRuntimeCoreReleases(site.cores, rows, site.matrix);
}
