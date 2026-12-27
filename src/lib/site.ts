// The validated snapshot written by `scripts/prebuild.ts`. Pages import this
// instead of reading input directories, so every page renders the same data.
import { engineFamilies } from './platforms.ts';
import aliasSnapshot from '../../build/search-aliases.json';
import generated from '../generated/site-data.json';
import { catalogTitle, type SiteData } from './site-data.ts';

import { integrations } from './integrations.ts';

const snapshot = generated as SiteData;
const searchAliases: Record<string, NonNullable<SiteData['titles']['vn'][string]['searchAliases']>> = aliasSnapshot.works;
for (const [id, work] of Object.entries(snapshot.titles.vn)) {
  if (searchAliases[id]) work.searchAliases = searchAliases[id];
}
export const site = {
  ...snapshot,
  matrix: [...snapshot.matrix, ...integrations.filter(row =>
    !snapshot.matrix.some(core => core.plugin_id === row.plugin_id))]
    .map(core => ({ ...core, core: catalogTitle(snapshot.core_titles, core.plugin_id, core.core) })),
  cores: snapshot.cores.map(row => ({
    ...row, display_name: catalogTitle(snapshot.core_titles, row.plugin_id, row.display_name),
  })),
};

// Keep producer-only targets out of Manager downloads and v2 runtime metadata.
export const webBuilds = site.web_builds ?? [];
export const webTargets = [...new Set(webBuilds.map(build => build.target))];
export const coreMatrix = site.matrix.map(core => ({
  ...core,
  targets: [...core.targets, ...webBuilds.filter(build => build.plugin_id === core.plugin_id)
    .map(build => ({ target: build.target, status: 'supported' as const, reason: null }))],
}));

export const buildFamilies = engineFamilies(site.matrix, site.targets).map(family => ({
  ...family,
  states: [...family.states, {
    platform: 'web' as const,
    state: family.cores.some(core => webBuilds.some(b => b.plugin_id === core.plugin_id))
      ? 'supported' as const : 'none' as const,
  }],
}));

export const ORG_URL = 'https://github.com/Project-Shinkirou';
export const ISSUES_URL = 'https://github.com/Project-Shinkirou/ShinkiEMU/issues';
export const DISCUSSIONS_URL = 'https://github.com/Project-Shinkirou/ShinkiEMU/discussions';
export const METADATA_ISSUES_URL = 'https://github.com/Project-Shinkirou/shinki-metadata/issues';
/** Compatibility reports: the shinki-metadata `compatibility.yml` issue form. */
export const COMPAT_ISSUE_URL = `${METADATA_ISSUES_URL}/new?template=compatibility.yml`;
/** Luau patch submissions: the shinki-metadata `patch.yml` issue form. */
export const PATCH_ISSUE_URL = `${METADATA_ISSUES_URL}/new?template=patch.yml`;
export const RELEASES_URL = 'https://github.com/Project-Shinkirou/ShinkiEMU/releases';
