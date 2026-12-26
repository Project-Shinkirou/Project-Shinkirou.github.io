import { checkCoreCatalogVersions, coreIdentityLabel, mergeRuntimeCoreReleases,
  type SiteData, type RuntimeCoreRelease } from './site-data.ts';

interface WebPin {
  repo: string;
  tag: string;
  commit: string;
  sha256: string;
  targets: string[];
  native_tag?: string;
  core?: string;
  family?: string;
  family_id?: string;
  legacy_fork?: {
    upstream: string;
    license: string;
    assets: Record<string, {name: string; size: number; sha256: string}>;
  };
}

function matchesProducer(row: RuntimeCoreRelease, pin: WebPin) {
  if (row.identity) return !pin.legacy_fork && row.identity.adapter.commit === pin.commit;
  if (row.version !== pin.tag) return false;
  if (!pin.legacy_fork) return row.plugin_id.startsWith('shinki.emu.');
  // These two initial releases predate typed fork identities. Bind each ZIP
  // independently so the exception cannot authorize a replacement or new tag.
  const asset = pin.legacy_fork.assets[row.runtime.target];
  return pin.tag === '0.1.0' && ['shinki-emu-xsystem35', 'yuka-rs'].includes(row.plugin_id) &&
    row.runtime.display_name === pin.core && row.license === pin.legacy_fork.license &&
    asset && asset.sha256 === row.sha256 && asset.size === row.size &&
    row.url === pin.repo + '/releases/download/' + pin.tag + '/' + asset.name;
}

// Bind the matrix to reviewed releases. Platform availability conveys no game test result.
export function applyWebReleases(
  site: Pick<SiteData, 'matrix' | 'cores' | 'web_builds'>, rows: RuntimeCoreRelease[], pins: Record<string, WebPin>,
) {
  site.web_builds ??= [];
  for (const [plugin, pin] of Object.entries(pins)) {
    // A Web-only release leaves installed native binaries at their original version.
    if (pin.native_tag !== undefined && !(plugin === 'shinki.emu.musica' &&
        pin.tag === '0.1.2' && pin.native_tag === '0.1.1' && pin.family_id === 'musica'))
      throw new Error('Unreviewed native release for ' + plugin);
    const batch = rows.filter(r => r.plugin_id === plugin &&
      r.release_tag === (r.platform === 'web-wasm32' ? pin.tag : pin.native_tag ?? pin.tag));
    const web = batch.find(r => r.platform === 'web-wasm32');
    const win = batch.find(r => r.platform === 'windows-x86_64');
    const existing = site.matrix.find(core => core.plugin_id === plugin);
    const family = plugin === 'NP2kai' ? 'NEC PC-98' : plugin === 'ppsspp' ? 'Sony PSP' : existing?.family ?? pin.family;
    const familyId = plugin === 'NP2kai' ? 'pc98' : plugin === 'ppsspp' ? 'psp' : pin.family_id ?? web?.runtime.implementations[0]?.family_id;
    if (!web || !win || !family || !familyId || (existing && existing.repo !== pin.repo) ||
        !/^[a-f0-9]{40}$/.test(pin.commit) || web.sha256 !== pin.sha256 ||
        JSON.stringify(batch.map(r => r.runtime.target).sort()) !== JSON.stringify(pin.targets) ||
        batch.some(r => r.repo !== pin.repo || r.license !== web.license ||
          (pin.native_tag && r !== web ? r.version !== pin.native_tag || !!r.identity :
            r.version !== web.version || !matchesProducer(r, pin)) ||
          r.runtime.implementations.length !== 1 || r.runtime.implementations[0]?.plugin_id !== plugin ||
          r.runtime.implementations[0]?.family_id !== familyId)) throw new Error('Invalid reviewed release for ' + plugin);
    const identity = web.identity;
    const current = {
      version: identity ? coreIdentityLabel(identity) : web.version, revision: pin.commit,
      revision_repo: pin.repo, repo: pin.repo, release: identity ? null : {repo: pin.repo, tag: pin.tag},
      upstream: identity?.upstream.repo ?? pin.legacy_fork?.upstream ?? null, adapter_branch: identity?.adapter.branch ?? null,
      license: web.license, identity,
    };
    if (existing) {
      Object.assign(existing, current);
      if (pin.core) existing.core = pin.core;
      for (const target of existing.targets) {
        if (pin.targets.includes(target.target)) {
          target.status = 'supported';
          target.reason = null;
        } else if (target.status === 'supported') throw new Error('Missing release target ' + target.target);
      }
    }
    else site.matrix.push({
      ...current, plugin_id: plugin, engineKey: familyId, core: pin.core ?? win.runtime.display_name, family,
      logical_cores: [], publish_blocked: null,
      targets: batch.filter(row => row.platform !== 'web-wasm32')
        .map(row => ({target: row.runtime.target, status: 'supported' as const, reason: null})),
    });
    site.cores = mergeRuntimeCoreReleases(site.cores, batch, site.matrix);
    site.web_builds.push({plugin_id: plugin, target: web.runtime.target, commit: pin.commit});
  }
  checkCoreCatalogVersions(site.matrix, site.cores);
}
