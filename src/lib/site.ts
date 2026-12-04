// The validated snapshot written by `scripts/prebuild.ts`. Pages import this
// instead of reading input directories, so every page renders the same data.
import generated from '../generated/site-data.json';
import type { SiteData } from './site-data.ts';

export const site = generated as SiteData;

export const ORG_URL = 'https://github.com/Project-Shinkirou';
export const ISSUES_URL = 'https://github.com/Project-Shinkirou/ShinkiEMU/issues';
export const DISCUSSIONS_URL = 'https://github.com/Project-Shinkirou/ShinkiEMU/discussions';
export const METADATA_ISSUES_URL = 'https://github.com/Project-Shinkirou/shinki-metadata/issues';
/** Compatibility reports: the shinki-metadata `compatibility.yml` issue form. */
export const COMPAT_ISSUE_URL = `${METADATA_ISSUES_URL}/new?template=compatibility.yml`;
/** Luau patch submissions: the shinki-metadata `patch.yml` issue form. */
export const PATCH_ISSUE_URL = `${METADATA_ISSUES_URL}/new?template=patch.yml`;
export const RELEASES_URL = 'https://github.com/Project-Shinkirou/ShinkiEMU/releases';
