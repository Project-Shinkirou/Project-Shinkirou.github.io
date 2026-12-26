import { createHash } from 'node:crypto';
import { checkCoreCatalogVersions, coreIdentityLabel, mergeRuntimeCoreReleases,
  type SiteData, type RuntimeCoreRelease, type CoreImplementation, type MatrixCore } from './site-data.ts';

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
  web_implementations?: CoreImplementation[];
  native_implementations_sha256?: string;
}

function matchesProducer(row: RuntimeCoreRelease, pin: WebPin) {
  if (row.identity) return row.identity.adapter.repo === pin.repo &&
    row.identity.adapter.commit === pin.commit;
  return row.plugin_id.startsWith('shinki.emu.') && row.version === pin.tag;
}

function pairs(rows: readonly CoreImplementation[]) {
  return JSON.stringify(rows.map(({plugin_id, family_id}) => [plugin_id, family_id]));
}

export function nativeImplementationsDigest(rows: readonly CoreImplementation[]) {
  return createHash('sha256').update(pairs(rows)).digest('hex');
}

function reviewedScope(pin: WebPin, batch: RuntimeCoreRelease[], web: RuntimeCoreRelease,
  win: RuntimeCoreRelease, existing: MatrixCore | undefined, matrix: MatrixCore[]) {
  const native = win.runtime.implementations;
  const subset = web.runtime.implementations;
  const approved = pin.web_implementations;
  if (!Array.isArray(approved) || !pin.native_implementations_sha256 || pin.native_tag ||
      !web.identity ||
      nativeImplementationsDigest(native) !== pin.native_implementations_sha256 ||
      !subset.length || subset.length >= native.length || pairs(subset) !== pairs(approved) ||
      [native, subset].some(list => list.some((item, i) => i > 0 && item.plugin_id <= list[i-1].plugin_id)) ||
      subset.some(item => !native.some(n => n.plugin_id === item.plugin_id && n.family_id === item.family_id)) ||
      web.runtime.android_context !== win.runtime.android_context ||
      batch.some(row => row.runtime.display_name !== win.runtime.display_name ||
        (row !== web && pairs(row.runtime.implementations) !== pairs(native))) ||
      matrix.some(core => core.plugin_id !== web.plugin_id && native.some(item =>
        core.plugin_id === item.plugin_id || core.logical_cores.some(logical => logical.id === item.plugin_id)))) {
    throw new Error('Invalid reviewed Web subset for ' + web.plugin_id);
  }
  return {
    web_scope: { implementations: subset, version: web.version, release_tag: web.release_tag },
    logical_cores: native.filter(item => item.plugin_id !== web.plugin_id).map(item => ({
      id: item.plugin_id, family_id: item.family_id,
      family_name: existing?.logical_cores.find(l => l.id === item.plugin_id &&
        l.family_id === item.family_id)?.family_name ?? item.family_id,
    })),
  };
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
    const scoped = pin.web_implementations !== undefined || pin.native_implementations_sha256 !== undefined;
    const familyId = plugin === 'NP2kai' ? 'pc98' : plugin === 'ppsspp' ? 'psp' : pin.family_id ?? (scoped ? existing?.engineKey : web?.runtime.implementations[0]?.family_id);
    if (!web || !win || !family || (!scoped && !familyId) || existing?.publish_blocked ||
        new Set(batch.map(row => row.platform)).size !== batch.length ||
        new Set(pin.targets).size !== pin.targets.length || (existing && existing.repo !== pin.repo) ||
        !/^[a-f0-9]{40}$/.test(pin.commit) || web.sha256 !== pin.sha256 ||
        JSON.stringify(batch.map(r => r.runtime.target).sort()) !== JSON.stringify(pin.targets) ||
        batch.some(r => r.repo !== pin.repo || r.license !== web.license ||
          (pin.native_tag && r !== web ? r.version !== pin.native_tag || !!r.identity :
            r.version !== web.version || !matchesProducer(r, pin)) ||
          (!scoped && (r.runtime.implementations.length !== 1 ||
            r.runtime.implementations[0]?.plugin_id !== plugin ||
            r.runtime.implementations[0]?.family_id !== familyId)))) {
      throw new Error('Invalid reviewed release for ' + plugin);
    }
    const scope = scoped ? reviewedScope(pin, batch, web, win, existing, site.matrix) : undefined;
    const identity = web.identity;
    const current = {
      version: identity ? coreIdentityLabel(identity) : web.version, revision: pin.commit,
      revision_repo: pin.repo, repo: pin.repo, release: identity ? null : {repo: pin.repo, tag: pin.tag},
      upstream: identity?.upstream.repo ?? null, adapter_branch: identity?.adapter.branch ?? null,
      license: web.license, identity,
    };
    if (existing) {
      Object.assign(existing, current, scope);
      if (pin.core) existing.core = pin.core;
      for (const row of batch) {
        if (row !== web && !existing.targets.some(t => t.target === row.runtime.target))
          existing.targets.push({target: row.runtime.target, status: 'supported', reason: null});
      }
      for (const target of existing.targets) {
        // iOS and OpenHarmony availability comes from the separate assembly inventory.
        if (target.target.includes('-apple-ios') || target.target.endsWith('-ohos')) {
          if (scoped && target.status === 'supported') {
            target.status = 'blocked';
            target.reason = 'No reviewed assembly input for this release.';
          }
          continue;
        }
        if (pin.targets.includes(target.target)) {
          target.status = 'supported';
          target.reason = null;
        } else if (target.status === 'supported') throw new Error('Missing release target ' + target.target);
      }
    }
    else site.matrix.push({
      ...current, plugin_id: plugin, engineKey: familyId, core: pin.core ?? win.runtime.display_name, family,
      logical_cores: [], publish_blocked: null, ...scope,
      targets: batch.filter(row => row.platform !== 'web-wasm32')
        .map(row => ({target: row.runtime.target, status: 'supported' as const, reason: null})),
    });
    site.cores = mergeRuntimeCoreReleases(site.cores, batch, site.matrix);
    site.web_builds.push({plugin_id: plugin, target: web.runtime.target, commit: pin.commit});
  }
  checkCoreCatalogVersions(site.matrix, site.cores);
}
