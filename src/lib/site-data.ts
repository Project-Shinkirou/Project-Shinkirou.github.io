import { createHash } from 'node:crypto';

// Data contract for the portal build. The prebuild script validates the
// ShinkiEMU metadata snapshot against these rules and writes a normalized
// `src/generated/site-data.json`; pages only read that validated file.
//
// The rules mirror the Rust DTO validators in ShinkiEMU
// (`Source/Providers/shinki-emu-metadata`) closely enough that a snapshot the
// portal accepts is also accepted by the Manager. The Rust crate stays the
// schema source of truth; this module only refuses data the site cannot render
// honestly.

export const INDEX_SCHEMA = 'shinki.emu.metadata.index.v1';
export const COMPATIBILITY_SCHEMA = 'shinki.emu.compatibility.v4';
export const COMPATIBILITY_V5_SCHEMA = 'shinki.emu.compatibility.v5';
export const CORES_SCHEMA = 'shinki.emu.cores.v1';
export const CORES_V2_SCHEMA = 'shinki.emu.cores.v2';
export const CORES_V3_SCHEMA = 'shinki.emu.cores.v3';
export const CORE_REPOSITORY_V2_SCHEMA = 'shinki.emu.core_repository.v2';
export const ENGINE_FAMILIES_SCHEMA = 'shinki.emu.engine_families.v1';
export const CORE_ABI_V3 = 'shinki.emu.native.c.v3';
export const ANDROID_CONTEXT_MODES = ['optional', 'required'] as const;
export type AndroidContextMode = (typeof ANDROID_CONTEXT_MODES)[number];
export const MAX_CORE_IMPLEMENTATIONS = 128;
/** Core catalog files of a snapshot, newest first; the portal reads the first one indexed. */
export const CORE_CATALOG_FILES = ['cores-v3.json', 'cores-v2.json', 'cores.json'] as const;
export type CoreCatalogFile = (typeof CORE_CATALOG_FILES)[number];
export const PATCHES_SCHEMA = 'shinki.emu.patches.v1';
export const PATCHES_V2_SCHEMA = 'shinki.emu.patches.v2';

export const RELEASE_DOWNLOAD_PREFIX =
  'https://github.com/Project-Shinkirou/ShinkiEMU/releases/download/';
export const SHINKIEMU_REPO = 'https://github.com/Project-Shinkirou/ShinkiEMU';
export const METADATA_REPO = 'https://github.com/Project-Shinkirou/shinki-metadata';
export const ROUKAKU_REPO = 'https://github.com/Project-Shinkirou/RoukakuEngine';

/**
 * The one organization repository allowed to publish each core in
 * `cores-v3.json` (same table as `designated_release_repo` in ShinkiEMU
 * `shinki-emu-metadata/src/cores.rs`). Catalog provenance never authorizes
 * another repository for an existing plugin ID.
 */
const DESIGNATED_CORE_REPOS: Readonly<Record<string, string>> = {
  'shinki.emu.adv32': 'shinki-emu-adv32',
  'shinki.emu.cmvs': 'shinki-emu-cmvs',
  'shinki.emu.flyingshine-dsf': 'shinki-emu-flyingshine-dsf',
  'shinki.emu.lucifen': 'shinki-emu-lucifen',
  'shinki.emu.musica': 'shinki-emu-musica',
  'whitealbum2-Android': 'whitealbum2-Android',
  'art3m1s-core': 'art3m1s-core',
  'cmvs-rs': 'cmvs-rs',
  CrySirror: 'CrySirror',
  'ethornell-rs': 'ethornell-rs',
  impacto: 'impacto',
  'kirikiroid2-web': 'kirikiroid2-web',
  krkr2: 'krkr2',
  ReMinori: 'ReMinori',
  renpy: 'renpy',
  rfvp: 'rfvp',
  'sena-rs': 'sena-rs',
  siglus_rs: 'siglus_rs',
};

/** Designated owner repository URL of a core, or null for a plugin ID without one. */
export function designatedCoreRepo(pluginId: string): string | null {
  const name = Object.hasOwn(DESIGNATED_CORE_REPOS, pluginId) ? DESIGNATED_CORE_REPOS[pluginId] : undefined;
  return name === undefined ? null : `https://github.com/Project-Shinkirou/${name}`;
}

export const MAX_INDEXED_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_INDEXED_TOTAL_BYTES = 64 * 1024 * 1024;
export const MAX_INDEXED_FILES = 4096;
/** Upper bound for a hosted v1 attachment and for each file a v2 script declares it downloads. */
export const MAX_HOSTED_PATCH_BYTES = 1024 * 1024 * 1024;
export const MAX_CORE_PACKAGE_BYTES = 512 * 1024 * 1024;

export const PLATFORMS = ['windows', 'linux', 'macos', 'android', 'ios', 'ohos'] as const;
export const ARCHITECTURES = ['x86_64', 'aarch64'] as const;
export const VARIANTS = ['desktop', 'device', 'simulator'] as const;
export const REPORT_PLATFORMS = [...PLATFORMS, 'web'] as const;
export const REPORT_ARCHITECTURES = [...ARCHITECTURES, 'wasm32'] as const;
export const REPORT_VARIANTS = [...VARIANTS, 'browser'] as const;
export const STATUSES = ['perfect', 'completable', 'flawed', 'boot_only', 'unplayable'] as const;
/** patches.v1 kinds; v2 lists reviewed recipes only. */
export const PATCH_KINDS = ['recipe', 'external', 'hosted'] as const;

export type Platform = (typeof REPORT_PLATFORMS)[number];
export type Architecture = (typeof ARCHITECTURES)[number];
export type Variant = (typeof VARIANTS)[number];
export type Status = (typeof STATUSES)[number];
export type PatchKind = (typeof PATCH_KINDS)[number];

export interface IndexedFile {
  path: string;
  sha256: string;
  size: number;
}

export interface MetadataIndex {
  schema: string;
  generated_at_unix_ms: number;
  source_commit: string;
  files: IndexedFile[];
}

export interface CompatibilityEntry {
  vn_id: string;
  release_id: string;
  emulator: string;
  status: Status;
  notes: string | null;
  emulator_version: string | null;
  manager_version: string | null;
  platform: (typeof REPORT_PLATFORMS)[number];
  architecture: (typeof REPORT_ARCHITECTURES)[number];
  variant: (typeof REPORT_VARIANTS)[number];
  issue: number | null;
  updated_at_unix_ms: number;
}

/** Upstream repository and ref a third-party core release is based on. */
export interface CoreUpstreamIdentity {
  repo: string;
  ref_kind: 'tag' | 'branch';
  /** Raw upstream ref name, kept verbatim for display. */
  ref_name: string;
  commit: string;
}

/** Organization fork branch and commit that adapt the upstream ref. */
export interface CoreAdapterIdentity {
  repo: string;
  branch: string;
  commit: string;
}

/**
 * Provenance of a third-party release in `cores-v2.json`. Its `version` is a
 * deterministic digest of these fields; the release order is the monotonic
 * `release_sequence`, never the text of a tag, branch or hash.
 */
export interface CoreIdentity {
  upstream: CoreUpstreamIdentity;
  adapter: CoreAdapterIdentity;
  release_sequence: number;
}

/** One downloadable core package. */
export interface CoreRelease {
  plugin_id: string;
  display_name: string;
  family_name: string;
  version: string;
  abi: string;
  platform: string;
  url: string;
  sha256: string;
  size: number;
  license: string;
  release_tag: string;
  /** Repository whose release hosts `url`: the ShinkiEMU monorepo, or the core's designated owner repository (v3). */
  repo: string;
  /** Logical IDs for this exact platform and version, absent on legacy downloads. */
  implementations?: CoreImplementation[];
  /** Present on new third-party releases; null for legacy and self-owned SemVer entries. */
  identity: CoreIdentity | null;
}

/** One runnable logical implementation advertised by a v2 core package. */
export interface CoreImplementation {
  plugin_id: string;
  family_id: string;
}

/** Package-level runtime descriptor carried by v2 core manifests and repository rows. */
export interface RuntimeDescriptor {
  display_name: string;
  target: string;
  android_context: AndroidContextMode;
  implementations: CoreImplementation[];
}

/** One downloadable core package in the official v2 core repository feed. */
export interface RuntimeCoreRelease {
  plugin_id: string;
  version: string;
  abi: string;
  platform: string;
  url: string;
  size: number;
  sha256: string;
  license: string;
  release_tag: string;
  runtime: RuntimeDescriptor;
  identity: CoreIdentity | null;
  repo: string;
}

export interface LocalizedText {
  'zh-CN': string;
  en: string;
  /**
   * Optional Japanese text. patches.v1 in ShinkiEMU currently carries only
   * zh-CN and en, so real snapshots omit it and Japanese pages fall back to
   * English, then Chinese (`localizedText` in i18n.ts).
   */
  ja?: string;
}

export interface PatchArtifact {
  url: string;
  sha256: string;
  size: number;
  file_name: string;
}

/** One entry of the legacy `patches.json` (patches.v1), still published for older Managers. */
export interface LegacyPatchEntry {
  id: string;
  title: LocalizedText;
  version: string;
  vn_ids: string[];
  release_ids: string[];
  emulators: string[];
  kind: PatchKind;
  source_url: string | null;
  license: string;
  authorization_url: string | null;
  summary: LocalizedText;
  issue_url: string | null;
  artifact: PatchArtifact | null;
  recipe: { script: string } | null;
}

/** A file that identifies a release: the recipe accepts only inputs with this size and digest. */
export interface PatchFingerprint {
  path: string;
  size: number;
  sha256: string;
}

/** A concrete release a patches.v2 recipe applies to. */
export interface PatchRelease {
  release_id: string;
  vn_id: string;
  title: LocalizedText;
  /** Distribution channel or medium as published (DL, boxed, Steam, …). */
  edition: string;
  /** The release's own version number; null when the source material has none. */
  game_version: string | null;
  fingerprints: PatchFingerprint[];
}

/** A file a catalog script may download; the runtime only fetches an exact match of all three fields. */
export interface PatchDownload {
  url: string;
  sha256: string;
  size: number;
}

/**
 * A patch as the portal lists it: a patches.v2 entry, or a legacy v1 entry
 * (with no releases) while a snapshot has no `patches-v2.json` yet.
 */
export interface PatchEntry {
  id: string;
  title: LocalizedText;
  version: string;
  /** Works the patch applies to, in first-seen order. */
  vn_ids: string[];
  releases: PatchRelease[];
  emulators: string[];
  source_url: string | null;
  license: string;
  authorization_url: string | null;
  summary: LocalizedText;
  issue_url: string | null;
  recipe: { script: string } | null;
  /** Files the script declares it downloads; empty means it may not download anything. */
  downloads: PatchDownload[];
}

export interface MatrixTarget {
  target: string;
  status: 'supported' | 'blocked';
  reason: string | null;
}

/** A core release recorded in the indexed catalog (`release.repo` hosts the tag). */
export interface CoreReleaseRef {
  repo: string;
  tag: string;
}

/** A logical engine exposed by a multi-engine core package (e.g. CrySirror). */
export interface LogicalCore {
  id: string;
  family_id: string;
  family_name: string;
}

/** One core of ShinkiEMU `build/cores.toml`, with targets in `build/targets.toml` order. */
export interface MatrixCore {
  candidatePlatforms?: string;
  engineKey?: string;
  /** Set only for a reviewed Web subset. Signed inputs keep the full native inventory. */
  web_scope?: { implementations: CoreImplementation[]; release_tag: string; version: string };
  native_assets?: {platform: string; digest: string; tag: string; url: string}[];
  core: string;
  plugin_id: string;
  family: string;
  license: string;
  /** Logical engine descriptors exposed by a multi-engine package; empty for single-engine cores. */
  logical_cores: LogicalCore[];
  /**
   * Readable label of the current third-party adapter snapshot (upstream ref,
   * upstream and adapter short commits), or the SemVer of a first-party core's
   * newest catalog release. Null for a first-party core without one.
   */
  version: string | null;
  /** Commit `version` is built from; it lives in `revision_repo`. Null with `version`. */
  revision: string | null;
  /** Repository holding `revision`: the adapter fork, the owner repo, or ShinkiEMU for legacy monorepo releases. */
  revision_repo: string | null;
  /** Source repository of the core: the organization fork of a third-party core, or a first-party owner repository. */
  repo: string;
  /** First-party catalog release `version` comes from; null for third-party cores and unreleased first-party cores. */
  release: CoreReleaseRef | null;
  /** Original upstream project of a third-party core; null for first-party cores. */
  upstream: string | null;
  /** Adapter branch of the organization fork; null for first-party cores. */
  adapter_branch: string | null;
  /** Provenance of the current third-party adapter snapshot; null for first-party cores. */
  identity: CoreIdentity | null;
  /** Non-empty when binaries are withheld until distribution review closes. */
  publish_blocked: string | null;
  targets: MatrixTarget[];
}

/** One target of ShinkiEMU `build/targets.toml`, including the Manager's own status. */
export interface BuildTarget {
  triple: string;
  platform: Platform;
  architecture: Architecture;
  variant: Variant;
  manager: MatrixTarget;
}

export interface BuildInventory {
  targets: BuildTarget[];
  cores: MatrixCore[];
}

export interface SiteSources {
  roukaku_commit: string;
  shinkiemu_commit: string;
  metadata_commit: string;
  /** Latest published Manager release tag at build time, `null` before the first release. */
  manager_release_tag: string | null;
  generated_at: string;
  /** True when `/data/shinkiemu/v2/` is prepared and published alongside v1. */
  metadata_v2: boolean;
}

/** VNDB cover thumbnail fetched at build time for visual novels. */
export interface VndbCover {
  url: string;
  width: number;
  height: number;
  sensitive: boolean;
}

/** VNDB title of a work or release, fetched at build time. */
export interface VndbTitle {
  /** Search-only records, not edition titles or evidence of compatibility. */
  searchAliases?: { vndb: string[]; bangumi: Record<string, string[]> };
  /** VNDB main title (romanized when the original script is not Latin). */
  title: string;
  /** Title in the original script when it differs from `title`. */
  alttitle: string | null;
  /** Optional VNDB cover thumbnail (`vn` entries only). */
  cover: VndbCover | null;
}

export interface VndbTitles {
  vn: Record<string, VndbTitle>;
  release: Record<string, VndbTitle>;
}

/** VNDB releases made with one engine family (exact VNDB `engine` strings). */
export interface FamilyCoverage {
  family: string;
  engines: string[];
  releases: number;
}

/** VNDB release/work counts per engine family and VNDB catalog totals, fetched at build time. */
export interface VndbCoverage {
  fetched_at: string;
  /** Total visual novel works in VNDB (`GET /kana/stats` `vn`). */
  total_vns: number;
  /** Unique VNDB visual novels that have at least one release with an engine recorded. */
  engine_vns: number;
  /** Unique VNDB visual novels that have at least one release using a supported engine. */
  supported_engine_vns: number;
  /** VNDB releases with any engine recorded. */
  engine_releases: number;
  /** Families in `build/cores.toml` order. */
  families: FamilyCoverage[];
  /** Sum of the family counts; engine strings are disjoint, so no release counts twice. */
  total: number;
}

/** A Manager release archive for one platform. */
export interface ManagerAsset {
  name: string;
  url: string;
  size: number;
  sha256: string | null;
  platform: Platform;
  architecture: Architecture | 'universal';
  /** Set for device test packages: the iOS sideload IPA, legacy iOS `-device-test.zip` and the OpenHarmony test-signed HAP. */
  variant: Variant | null;
}

export interface ManagerRelease {
  tag: string;
  version: string;
  prerelease: boolean;
  published_at: string;
  html_url: string;
  /** Platform packages; source bundles and other attachments are left out. */
  assets: ManagerAsset[];
}

export interface RecognizedEngine {
  id: string;
  label: string;
}

export function parseCoreTitles(value: Json): Record<string, string> {
  return Object.fromEntries(Object.entries(record(value, 'core-titles.json')).map(([id, raw]) => {
    const title = boundedSingleLineText(raw, id, 1, 64);
    if (!isCoreId(id) || title.trim() !== title) throw new DataError(id, 'invalid core title');
    return [id, title];
  }));
}

export function catalogTitle(titles: Record<string, string> | undefined, id: string, fallback: string) {
  return titles && Object.hasOwn(titles, id) ? titles[id] : fallback;
}

export interface SiteData {
  core_titles?: Record<string, string>;
  /** True when any input came from `fixtures/synthetic/`; such builds are never deployed. */
  synthetic: boolean;
  index: {
    generated_at_unix_ms: number;
    source_commit: string;
    file_count: number;
  };
  sources: SiteSources;
  titles: VndbTitles;
  coverage: VndbCoverage;
  manager_release: ManagerRelease | null;
  compatibility: CompatibilityEntry[];
  cores: CoreRelease[];
  patches: PatchEntry[];
  targets: BuildTarget[];
  matrix: MatrixCore[];
  web_builds?: { plugin_id: string; target: string; commit: string | null }[];
  /** Classic visual novel engine families recognized by Manager's library scanner (`build/engine-families.toml`). */
  recognized_engines: RecognizedEngine[];
}

export class DataError extends Error {
  constructor(where: string, message: string) {
    super(`${where}: ${message}`);
    this.name = 'DataError';
  }
}

type Json = unknown;

function record(value: Json, where: string): Record<string, Json> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DataError(where, 'expected an object');
  }
  return value as Record<string, Json>;
}

function only(object: Record<string, Json>, where: string, allowed: readonly string[]): void {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) throw new DataError(where, `unknown field "${key}"`);
  }
}

function array(value: Json, where: string): Json[] {
  if (!Array.isArray(value)) throw new DataError(where, 'expected an array');
  return value;
}

function text(value: Json, where: string, min = 1, max = 1024): string {
  if (typeof value !== 'string') throw new DataError(where, 'expected a string');
  const length = [...value].length;
  if (length < min || length > max) throw new DataError(where, `length must be ${min}..${max}`);
  // Control characters other than newline/tab never reach rendered pages.
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)) {
    throw new DataError(where, 'contains control characters');
  }
  return value;
}

function optionalText(value: Json, where: string, min = 1, max = 1024): string | null {
  return value === undefined || value === null ? null : text(value, where, min, max);
}

function pattern(value: Json, where: string, regex: RegExp): string {
  if (typeof value !== 'string' || !regex.test(value)) {
    throw new DataError(where, `must match ${regex}`);
  }
  return value;
}

function oneOf<T extends string>(value: Json, where: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new DataError(where, `must be one of ${allowed.join(', ')}`);
  }
  return value as T;
}

function integer(value: Json, where: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new DataError(where, `must be an integer in ${min}..${max}`);
  }
  return value;
}

function https(value: Json, where: string): string {
  const raw = text(value, where, 1, 2048);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new DataError(where, 'must be an absolute URL');
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    throw new DataError(where, 'must be an https URL without credentials');
  }
  return raw;
}

function optionalHttps(value: Json, where: string): string | null {
  return value === undefined || value === null ? null : https(value, where);
}

function uniqueList(value: Json, where: string, item: (value: Json, where: string) => string): string[] {
  const list = array(value, where).map((entry, i) => item(entry, `${where}[${i}]`));
  if (new Set(list).size !== list.length) throw new DataError(where, 'contains duplicates');
  return list;
}

const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^([0-9a-f]{40}|[0-9a-f]{64})$/;
const VN_ID = /^v[0-9]{1,63}$/;
const RELEASE_ID = /^r[0-9]{1,63}$/;
const PLUGIN_ID = /^[A-Za-z0-9._-]{1,128}$/;
const TRIPLE = /^[a-z0-9_]+(-[a-z0-9_]+){1,4}$/;
const ASSET = /^[A-Za-z0-9._-]{1,256}$/;
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const ORG_REPO_PREFIX = 'https://github.com/Project-Shinkirou/';
const GITHUB_REPO = /^https:\/\/github\.com\/[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;
const CORE_COMMIT = /^[0-9a-f]{40}$/;
/** Backend `is_git_ref` character set; the structural rules follow below. */
const CORE_REF_NAME = /^[A-Za-z0-9._+\/-]{1,256}$/;
const CORE_RELEASE_SEQUENCE_MAX = 9007199254740991;
const CORE_REF_KINDS = ['tag', 'branch'] as const;

function coreRepo(value: Json, where: string, role: 'upstream' | 'adapter'): string {
  const repo = pattern(value, where, GITHUB_REPO);
  const [owner, name] = repo.slice('https://github.com/'.length).split('/');
  if (owner === '.' || owner === '..' || name === '.' || name === '..') {
    throw new DataError(where, 'must name an owner and repository, not a path segment');
  }
  const lower = repo.toLowerCase();
  if (lower.endsWith('.git')) throw new DataError(where, 'must not end with .git');
  if (role === 'adapter' && !repo.startsWith(ORG_REPO_PREFIX)) {
    throw new DataError(where, 'must be an organization fork');
  }
  if (role === 'upstream' && lower.startsWith(ORG_REPO_PREFIX.toLowerCase())) {
    throw new DataError(where, 'must be the original project, not the fork');
  }
  return repo;
}

function coreRefName(value: Json, where: string): string {
  const name = text(value, where, 1, 256);
  const segments = name.split('/');
  if (
    !CORE_REF_NAME.test(name) ||
    name.includes('..') ||
    name.includes('@{') ||
    name.includes('@') ||
    name.endsWith('.') ||
    segments.some((segment) => segment === '' || segment.startsWith('.') || segment.endsWith('.lock'))
  ) {
    throw new DataError(where, 'must be a valid Git ref');
  }
  return name;
}

function parseCoreUpstream(value: Json, where: string): CoreUpstreamIdentity {
  const upstream = record(value, where);
  only(upstream, where, ['repo', 'ref_kind', 'ref_name', 'commit']);
  return {
    repo: coreRepo(upstream.repo, `${where}.repo`, 'upstream'),
    ref_kind: oneOf(upstream.ref_kind, `${where}.ref_kind`, CORE_REF_KINDS),
    ref_name: coreRefName(upstream.ref_name, `${where}.ref_name`),
    commit: pattern(upstream.commit, `${where}.commit`, CORE_COMMIT),
  };
}

function parseCoreIdentity(value: Json, where: string): CoreIdentity {
  const identity = record(value, where);
  only(identity, where, ['upstream', 'adapter', 'release_sequence']);
  const adapter = record(identity.adapter, `${where}.adapter`);
  only(adapter, `${where}.adapter`, ['repo', 'branch', 'commit']);
  return {
    upstream: parseCoreUpstream(identity.upstream, `${where}.upstream`),
    adapter: {
      repo: coreRepo(adapter.repo, `${where}.adapter.repo`, 'adapter'),
      branch: coreRefName(adapter.branch, `${where}.adapter.branch`),
      commit: pattern(adapter.commit, `${where}.adapter.commit`, CORE_COMMIT),
    },
    release_sequence: integer(identity.release_sequence, `${where}.release_sequence`, 1, CORE_RELEASE_SEQUENCE_MAX),
  };
}

/** First 16 ASCII bytes of the raw upstream ref, each non-alphanumeric replaced by `-`. */
function coreRefSlug(refName: string): string {
  return refName.slice(0, 16).replace(/[^A-Za-z0-9]/g, '-').toLowerCase();
}

/**
 * SHA-256 over the canonical provenance lines in the order fixed by the
 * metadata contract, each field followed by LF. The digest, not a rendered
 * tag or branch name, identifies a third-party release.
 */
function coreIdentityDigest(identity: CoreIdentity): string {
  const canonical = [
    identity.upstream.repo,
    identity.upstream.ref_kind,
    identity.upstream.ref_name,
    identity.upstream.commit,
    identity.adapter.repo,
    identity.adapter.branch,
    identity.adapter.commit,
    String(identity.release_sequence),
  ]
    .map((field) => `${field}\n`)
    .join('');
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** Full readable provenance label for a third-party release. */
export function coreIdentityLabel(identity: CoreIdentity): string {
  return `${identity.upstream.ref_name}@${identity.upstream.commit.slice(0, 12)} (adapter ${identity.adapter.commit.slice(0, 12)})`;
}

/** The readable version a page shows: upstream ref + both short commits, or a manifest version. */
export function coreReleaseLabel(release: Pick<CoreRelease, 'identity' | 'version'>): string {
  return release.identity === null ? release.version : coreIdentityLabel(release.identity);
}

/**
 * Relative `/`-separated path without traversal, drive letters, alternate
 * streams, or Windows-trimmed trailing dots/spaces (same rule as the Rust
 * `is_safe_metadata_relative_path`).
 */
export function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.length > 256 || path.includes('..')) return false;
  return path
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && !segment.endsWith('.') && /^[A-Za-z0-9._-]+$/.test(segment));
}

/**
 * A game file path in a patches.v2 fingerprint: the player's own file name,
 * so any Unicode is allowed (same rule as the ShinkiEMU producer DTO): at most
 * 1024 UTF-8 bytes, `/`-separated, no absolute or drive path, backslash,
 * colon (drive or alternate stream), control character, `.`/`..` segment, or
 * segment ending in a dot or space.
 */
export function isSafeFingerprintPath(path: string): boolean {
  if (path === '' || Buffer.byteLength(path, 'utf8') > 1024 || /[\\:\u0000-\u001f\u007f]/.test(path)) return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..' && !/[. ]$/.test(segment));
}

export function parseIndex(value: Json): MetadataIndex {
  const object = record(value, 'index.json');
  only(object, 'index.json', ['schema', 'generated_at_unix_ms', 'source_commit', 'files']);
  if (object.schema !== INDEX_SCHEMA) throw new DataError('index.json.schema', `expected ${INDEX_SCHEMA}`);
  const files = array(object.files, 'index.json.files');
  if (files.length > MAX_INDEXED_FILES) throw new DataError('index.json.files', `more than ${MAX_INDEXED_FILES} files`);
  const seen = new Set<string>();
  let total = 0;
  const parsed = files.map((raw, i) => {
    const where = `index.json.files[${i}]`;
    const file = record(raw, where);
    only(file, where, ['path', 'sha256', 'size']);
    const path = text(file.path, `${where}.path`, 1, 256);
    if (!isSafeRelativePath(path) || path === 'index.json') throw new DataError(`${where}.path`, `unsafe path "${path}"`);
    const folded = path.toLowerCase();
    if (seen.has(folded)) throw new DataError(`${where}.path`, `duplicate (case-insensitive) path "${path}"`);
    seen.add(folded);
    const size = integer(file.size, `${where}.size`, 0, MAX_INDEXED_FILE_BYTES);
    total += size;
    return { path, sha256: pattern(file.sha256, `${where}.sha256`, SHA256), size };
  });
  if (total > MAX_INDEXED_TOTAL_BYTES) throw new DataError('index.json.files', 'total size exceeds 64 MiB');
  return {
    schema: INDEX_SCHEMA,
    generated_at_unix_ms: integer(object.generated_at_unix_ms, 'index.json.generated_at_unix_ms', 0),
    source_commit: pattern(object.source_commit, 'index.json.source_commit', COMMIT),
    files: parsed,
  };
}

/** Native reports can name a package or one of its declared implementations. */
export function reportCoreIds(row: RuntimeCoreRelease): string[] {
  return row.platform === 'web-wasm32'
    ? [row.plugin_id]
    : [row.plugin_id, ...row.runtime.implementations.map(impl => impl.plugin_id)];
}

export function parseCurrentReports(value: Json, catalog: readonly RuntimeCoreRelease[]): CompatibilityEntry[] {
  const reports = parseCompatibility(value, new Set(catalog.flatMap(reportCoreIds)));
  for (const report of reports) {
    if (!catalog.some(row => row.version === report.emulator_version &&
        row.platform === report.platform + '-' + report.architecture && reportCoreIds(row).includes(report.emulator))) {
      throw new DataError('compatibility-v5.json', 'v3 report has no matching release');
    }
  }
  return reports;
}

export function parseCompatibility(value: Json, cores: ReadonlySet<string>): CompatibilityEntry[] {
  const object = record(value, 'compatibility.json');
  const v5 = object.schema === COMPATIBILITY_V5_SCHEMA;
  const name = v5 ? 'compatibility-v5.json' : 'compatibility.json';
  only(object, name, ['schema', 'generated_at_unix_ms', 'entries']);
  if (!v5 && object.schema !== COMPATIBILITY_SCHEMA) {
    throw new DataError(`${name}.schema`, `expected ${COMPATIBILITY_SCHEMA} or ${COMPATIBILITY_V5_SCHEMA}`);
  }
  const emulatorVersionMax = v5 ? 88 : 64;
  const keys = new Set<string>();
  return array(object.entries, `${name}.entries`).map((raw, i) => {
    const where = `${name}.entries[${i}]`;
    const entry = record(raw, where);
    only(entry, where, [
      'vn_id', 'release_id', 'emulator', 'status', 'notes', 'emulator_version', 'manager_version',
      'platform', 'architecture', 'variant', 'issue', 'updated_at_unix_ms',
    ]);
    const platform = oneOf(entry.platform, `${where}.platform`, REPORT_PLATFORMS);
    const variant = oneOf(entry.variant, `${where}.variant`, REPORT_VARIANTS);
    const desktop = platform === 'windows' || platform === 'linux' || platform === 'macos';
    if (desktop !== (variant === 'desktop')) {
      throw new DataError(`${where}.variant`, `"${variant}" is not valid for platform "${platform}"`);
    }
    const emulator = pattern(entry.emulator, `${where}.emulator`, PLUGIN_ID);
    if (!cores.has(emulator)) throw new DataError(`${where}.emulator`, `unknown core "${emulator}"`);
    const parsed: CompatibilityEntry = {
      vn_id: pattern(entry.vn_id, `${where}.vn_id`, VN_ID),
      release_id: pattern(entry.release_id, `${where}.release_id`, RELEASE_ID),
      emulator,
      status: oneOf(entry.status, `${where}.status`, STATUSES),
      notes: optionalText(entry.notes, `${where}.notes`, 0, 1024),
      emulator_version: optionalText(entry.emulator_version, `${where}.emulator_version`, 1, emulatorVersionMax),
      manager_version: optionalText(entry.manager_version, `${where}.manager_version`, 1, 64),
      platform,
      architecture: oneOf(entry.architecture, `${where}.architecture`, REPORT_ARCHITECTURES),
      variant,
      issue: entry.issue === undefined || entry.issue === null ? null : integer(entry.issue, `${where}.issue`, 1),
      updated_at_unix_ms: integer(entry.updated_at_unix_ms, `${where}.updated_at_unix_ms`, 0),
    };
    if ((platform === 'web') !== (parsed.architecture === 'wasm32') ||
        (platform === 'web') !== (variant === 'browser')) throw new DataError(where, 'invalid Web target');
    if (platform === 'web') {
      let evidence: Json;
      try {
        evidence = JSON.parse(parsed.notes ?? 'null');
      } catch {
        throw new DataError(where, 'invalid Web evidence');
      }
      const proof = record(evidence, where);
      only(proof, where, ['kind', 'browser', 'target', 'isolation', 'evidence']);
      if (!v5 || !parsed.issue || !parsed.updated_at_unix_ms || !parsed.emulator_version || !parsed.manager_version ||
          proof.kind !== 'authorized-work') throw new DataError(where, 'verified work evidence required');
      oneOf(proof.target, where, ['wasm32-unknown-unknown', 'wasm32-unknown-emscripten'] as const);
      for (const k of ['browser', 'isolation', 'evidence']) text(proof[k], where, 1, 256);
      parsed.notes = [proof.browser, proof.target, proof.isolation, proof.evidence].join(' / ');
    }
    const key = [
      parsed.vn_id,
      parsed.release_id,
      parsed.emulator,
      parsed.platform,
      parsed.architecture,
      parsed.variant,
    ].join('/');
    if (keys.has(key)) throw new DataError(where, `duplicate record key ${key}`);
    keys.add(key);
    return parsed;
  });
}

/** `<tag>/<asset>` under the organization's ShinkiEMU release downloads (legacy hosted patches). */
function releaseAsset(url: string): { tag: string; asset: string } | null {
  if (!url.startsWith(RELEASE_DOWNLOAD_PREFIX)) return null;
  const [tag, asset, ...rest] = url.slice(RELEASE_DOWNLOAD_PREFIX.length).split('/');
  if (rest.length > 0 || !tag || !asset || !ASSET.test(tag) || !ASSET.test(asset)) return null;
  if (asset === '.' || asset === '..') return null;
  return { tag, asset };
}

/** Release tag and asset bytes accepted by the Rust `is_release_tag`/`is_asset_byte`. */
const CORE_RELEASE_PART = /^[A-Za-z0-9._+-]+$/;

function coreReleaseTag(value: Json, where: string): string {
  const tag = text(value, where, 1, 128);
  if (!CORE_RELEASE_PART.test(tag) || tag === '.' || tag === '..') {
    throw new DataError(where, 'must be a release tag of [A-Za-z0-9._+-], not . or ..');
  }
  return tag;
}

/**
 * The repository and `<tag>/<asset>` of a core download, checked on the raw
 * URL before any client could normalize it. Every catalog accepts the
 * ShinkiEMU monorepo release downloads; `cores-v3.json` additionally accepts
 * the core's designated owner repository, which must also be the adapter
 * repository of a typed identity.
 */
function coreReleaseLocation(
  url: string,
  pluginId: string,
  identity: CoreIdentity | null,
  v3: boolean,
): { repo: string; tag: string } | null {
  let repo: string;
  let path: string;
  if (url.startsWith(RELEASE_DOWNLOAD_PREFIX)) {
    repo = SHINKIEMU_REPO;
    path = url.slice(RELEASE_DOWNLOAD_PREFIX.length);
  } else {
    const designated = designatedCoreRepo(pluginId);
    const prefix = `${designated}/releases/download/`;
    if (!v3 || designated === null || !url.startsWith(prefix)) return null;
    if (identity !== null && identity.adapter.repo !== designated) return null;
    repo = designated;
    path = url.slice(prefix.length);
  }
  const [tag, asset, ...rest] = path.split('/');
  if (rest.length > 0 || tag === undefined || asset === undefined) return null;
  for (const [part, max] of [[tag, 128], [asset, 256]] as const) {
    if (part.length === 0 || part.length > max || part === '.' || part === '..' || !CORE_RELEASE_PART.test(part)) return null;
  }
  return { repo, tag };
}

const CORE_CATALOG_SCHEMAS: Record<CoreCatalogFile, string> = {
  'cores.json': CORES_SCHEMA,
  'cores-v2.json': CORES_V2_SCHEMA,
  'cores-v3.json': CORES_V3_SCHEMA,
};

/**
 * Validates one core catalog file against its own schema. `cores.json` (v1)
 * and `cores-v2.json` stay monorepo-only for older Managers; v2 adds typed
 * provenance to third-party releases. `cores-v3.json` keeps every published
 * entry and adds releases from each core's designated owner repository. The
 * portal reads the newest indexed file (`CORE_CATALOG_FILES` order); a
 * present file that fails validation fails the build instead of falling back.
 */
export function parseCores(value: Json, cores: ReadonlySet<string>, name: CoreCatalogFile): CoreRelease[] {
  const object = record(value, name);
  only(object, name, ['schema', 'entries']);
  const schema = CORE_CATALOG_SCHEMAS[name];
  if (object.schema !== schema) throw new DataError(`${name}.schema`, `expected ${schema}`);
  const v3 = schema === CORES_V3_SCHEMA;
  const keys = new Set<string>();
  /** plugin id + release_sequence -> version; one release can span platforms. */
  const sequences = new Map<string, string>();
  return array(object.entries, `${name}.entries`).map((raw, i) => {
    const where = `${name}.entries[${i}]`;
    const entry = record(raw, where);
    only(entry, where, [
      'plugin_id', 'display_name', 'family_name', 'version', 'abi', 'platform', 'url', 'sha256', 'size',
      'license', 'release_tag', 'identity',
    ]);
    const plugin_id = pattern(entry.plugin_id, `${where}.plugin_id`, PLUGIN_ID);
    if (!cores.has(plugin_id)) throw new DataError(`${where}.plugin_id`, `core "${plugin_id}" is not in build-cores.toml`);
    let identity: CoreIdentity | null = null;
    if (entry.identity === null) throw new DataError(`${where}.identity`, 'must be omitted, not null');
    if (entry.identity !== undefined) {
      if (schema === CORES_SCHEMA) throw new DataError(`${where}.identity`, `${CORES_SCHEMA} entries carry no identity`);
      identity = parseCoreIdentity(entry.identity, `${where}.identity`);
    }
    const versionText = text(entry.version, `${where}.version`, 1, 512);
    let version: string;
    if (identity === null) {
      if (versionText.length > 64) throw new DataError(`${where}.version`, 'legacy core version exceeds 64 characters');
      version = pattern(versionText, `${where}.version`, SEMVER);
    } else {
      const expected = `${identity.upstream.ref_kind}-${coreRefSlug(identity.upstream.ref_name)}-${coreIdentityDigest(identity)}`;
      if (versionText !== expected) {
        throw new DataError(`${where}.version`, `does not match the provenance digest (expected ${expected})`);
      }
      version = versionText;
    }
    const pluginSlug = plugin_id.toLowerCase().replace(/[._]/g, '-');
    if (identity !== null && pluginSlug.length > 32) {
      throw new DataError(`${where}.plugin_id`, 'external core slug exceeds 32 characters');
    }
    const release_tag = coreReleaseTag(entry.release_tag, `${where}.release_tag`);
    const url = https(entry.url, `${where}.url`);
    // Monorepo releases of a typed identity are tagged by plugin and version;
    // an owner repository names its own release tags.
    if (identity !== null && url.startsWith(RELEASE_DOWNLOAD_PREFIX)) {
      const expected = `core-${pluginSlug}-${version}`;
      if (release_tag !== expected) {
        throw new DataError(`${where}.release_tag`, `must be ${expected}`);
      }
    }
    const location = coreReleaseLocation(url, plugin_id, identity, v3);
    if (!location || location.tag !== release_tag) {
      const designated = designatedCoreRepo(plugin_id);
      throw new DataError(
        `${where}.url`,
        `must be ${RELEASE_DOWNLOAD_PREFIX}${release_tag}/<asset>` +
          (v3 && designated !== null ? ` or ${designated}/releases/download/${release_tag}/<asset>` : ''),
      );
    }
    const parsed: CoreRelease = {
      plugin_id,
      display_name: text(entry.display_name, `${where}.display_name`, 1, 64),
      family_name: text(entry.family_name, `${where}.family_name`, 1, 64),
      version,
      abi: text(entry.abi, `${where}.abi`, 1, 128),
      platform: pattern(entry.platform, `${where}.platform`, /^[a-z0-9_]{1,32}-[a-z0-9_]{1,32}$/),
      url,
      sha256: pattern(entry.sha256, `${where}.sha256`, SHA256),
      size: integer(entry.size, `${where}.size`, 1, MAX_CORE_PACKAGE_BYTES),
      license: text(entry.license, `${where}.license`, 1, 128),
      release_tag,
      repo: location.repo,
      identity,
    };
    const key = `${parsed.plugin_id}/${parsed.platform}/${parsed.version}`;
    if (keys.has(key)) throw new DataError(where, `duplicate release ${key}`);
    keys.add(key);
    if (identity !== null) {
      const sequenceKey = `${parsed.plugin_id}/${identity.release_sequence}`;
      const known = sequences.get(sequenceKey);
      if (known !== undefined && known !== version) {
        throw new DataError(`${where}.identity.release_sequence`, 'is reused with a different version');
      }
      sequences.set(sequenceKey, version);
    }
    return parsed;
  });
}

const WINDOWS_DEVICE_STEM = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const ENGINE_FAMILY_ID = /^[a-z][a-z0-9-]{0,63}$/;
const RUNTIME_TARGET_PLATFORMS: Readonly<Record<string, string>> = {
  'wasm32-unknown-unknown': 'web-wasm32',
  'wasm32-unknown-emscripten': 'web-wasm32',
  'x86_64-pc-windows-msvc': 'windows-x86_64',
  'x86_64-unknown-linux-gnu': 'linux-x86_64',
  'x86_64-apple-darwin': 'macos-x86_64',
  'aarch64-apple-darwin': 'macos-aarch64',
  'x86_64-linux-android': 'android-x86_64',
  'aarch64-linux-android': 'android-aarch64',
  'aarch64-apple-ios': 'ios-aarch64',
  'aarch64-apple-ios-sim': 'ios-aarch64',
  'x86_64-apple-ios': 'ios-x86_64',
  'aarch64-unknown-linux-ohos': 'ohos-aarch64',
  'x86_64-unknown-linux-ohos': 'ohos-x86_64',
};

/** Safe case-sensitive package/plugin ID (mirrors Rust `is_core_id`). */
export function isCoreId(value: string): boolean {
  if (!PLUGIN_ID.test(value) || value.includes('..') || value.endsWith('.')) return false;
  const dot = value.indexOf('.');
  const stem = dot === -1 ? value : value.slice(0, dot);
  return !WINDOWS_DEVICE_STEM.test(stem);
}

function boundedSingleLineText(value: Json, where: string, min: number, max: number): string {
  const raw = text(value, where, min, max);
  if (/[\u0000-\u001f\u007f-\u009f]/.test(raw)) {
    throw new DataError(where, 'contains control characters');
  }
  return raw;
}

function parseRuntimeDescriptor(value: Json, where: string): RuntimeDescriptor {
  const descriptor = record(value, where);
  only(descriptor, where, ['display_name', 'target', 'android_context', 'implementations']);
  const display_name = boundedSingleLineText(descriptor.display_name, `${where}.display_name`, 1, 64);
  if (display_name.trim().length === 0) {
    throw new DataError(`${where}.display_name`, 'must not be blank');
  }
  const target = text(descriptor.target, `${where}.target`, 1, 128);
  if (!Object.hasOwn(RUNTIME_TARGET_PLATFORMS, target)) {
    throw new DataError(`${where}.target`, `unsupported target "${target}"`);
  }
  const android_context = oneOf(descriptor.android_context, `${where}.android_context`, ANDROID_CONTEXT_MODES);
  if (android_context === 'required' && !target.endsWith('-android')) {
    throw new DataError(`${where}.android_context`, 'required is only valid on Android targets');
  }
  const rawImplementations = array(descriptor.implementations, `${where}.implementations`);
  if (rawImplementations.length < 1 || rawImplementations.length > MAX_CORE_IMPLEMENTATIONS) {
    throw new DataError(`${where}.implementations`, `must list 1..${MAX_CORE_IMPLEMENTATIONS} implementations`);
  }
  const implementations = rawImplementations.map((raw, i) => {
    const itemWhere = `${where}.implementations[${i}]`;
    const item = record(raw, itemWhere);
    only(item, itemWhere, ['plugin_id', 'family_id']);
    const plugin_id = text(item.plugin_id, `${itemWhere}.plugin_id`, 1, 128);
    if (!isCoreId(plugin_id)) throw new DataError(`${itemWhere}.plugin_id`, `invalid core ID "${plugin_id}"`);
    const family_id = pattern(item.family_id, `${itemWhere}.family_id`, ENGINE_FAMILY_ID);
    return { plugin_id, family_id };
  });
  for (let i = 1; i < implementations.length; i += 1) {
    if (implementations[i - 1].plugin_id >= implementations[i].plugin_id) {
      throw new DataError(`${where}.implementations`, 'must be strictly sorted by plugin_id without duplicates');
    }
  }
  return { display_name, target, android_context, implementations };
}

/**
 * Validates the official `/data/shinkiemu/v2/cores.json` repository feed.
 * Empty `entries` is valid; every entry carries a validated runtime descriptor
 * and an audited Project-Shinkirou release repository.
 */
export function parseCoreRepositoryV2(value: Json): RuntimeCoreRelease[] {
  const object = record(value, 'cores.json');
  only(object, 'cores.json', ['schema', 'entries']);
  if (object.schema !== CORE_REPOSITORY_V2_SCHEMA) {
    throw new DataError('cores.json.schema', `expected ${CORE_REPOSITORY_V2_SCHEMA}`);
  }
  return parseRuntimeRows(object.entries, CORE_ABI_V3);
}

export function parseCoreRepositoryV3(value: Json): RuntimeCoreRelease[] {
  const doc = record(value, 'cores.json');
  only(doc, 'cores.json', ['schema', 'entries']);
  const rows = array(doc.entries, 'cores.json.entries');
  if (doc.schema !== 'shinki.emu.core_repository.v3' || !rows.length || rows.length > 100_000) {
    throw new DataError('cores.json', 'expected nonempty v3 repository');
  }
  const slots = rows.map((value, i) => {
    const slot = record(value, 'entries[' + i + ']');
    only(slot, 'entry', ['platform', 'architecture', 'target', 'variant', 'abi_layout', 'release']);
    return slot;
  });
  const releases = parseRuntimeRows(slots.map((slot) => slot.release), 'shinki.emu.native.c.v4');
  const identities = new Map<string, string>();
  releases.forEach((row, i) => {
    const slot = slots[i];
    const [os, arch] = row.platform.split('-');
    const variant = os === 'web' ? 'browser' : os === 'android' ? 'device' : 'desktop';
    const layout = os === 'web' ? '53484b4900040002' : null;
    if (slot.platform !== os || slot.architecture !== arch || (slot.variant !== variant && !(os === 'web' && slot.variant === 'browser-portable-v1')) ||
        slot.target !== row.runtime.target || slot.abi_layout !== layout) {
      throw new DataError('entry', 'target or layout mismatch');
    }
    const key = row.plugin_id + '/' + row.version;
    const identity = row.repo + '/' + row.release_tag;
    if ((identities.get(key) ?? identity) !== identity) throw new DataError('entry', 'conflicting release');
    identities.set(key, identity);
  });
  return releases;
}

function parseRuntimeRows(entries: Json, expectedAbi: string): RuntimeCoreRelease[] {
  const rawEntries = array(entries, 'cores.json.entries');
  if (rawEntries.length > 100_000) {
    throw new DataError('cores.json.entries', 'more than 100000 entries');
  }
  const keys = new Set<string>();
  const sequences = new Map<string, string>();
  return rawEntries.map((raw, i) => {
    const where = `cores.json.entries[${i}]`;
    const entry = record(raw, where);
    only(entry, where, [
      'plugin_id', 'version', 'abi', 'platform', 'url', 'size', 'sha256', 'license', 'release_tag',
      'runtime', 'identity', 'repo',
    ]);
    const plugin_id = text(entry.plugin_id, `${where}.plugin_id`, 1, 128);
    if (!isCoreId(plugin_id)) throw new DataError(`${where}.plugin_id`, `invalid core ID "${plugin_id}"`);
    const runtime = parseRuntimeDescriptor(entry.runtime, `${where}.runtime`);
    if (runtime.target.includes('-ios') || runtime.target.endsWith('-ohos')) {
      throw new DataError(`${where}.runtime.target`, 'bundled mobile targets cannot be published as standalone packages');
    }
    const abi = text(entry.abi, `${where}.abi`, 1, 128);
    if (abi !== expectedAbi) throw new DataError(where + '.abi', 'expected ' + expectedAbi);
    if (expectedAbi === CORE_ABI_V3 && runtime.target.startsWith('wasm32-')) {
      throw new DataError(where, 'Web requires a v3 repository');
    }
    const platform = text(entry.platform, `${where}.platform`, 1, 64);
    if (platform !== RUNTIME_TARGET_PLATFORMS[runtime.target]) {
      throw new DataError(`${where}.platform`, `must match target platform ${RUNTIME_TARGET_PLATFORMS[runtime.target]}`);
    }
    let identity: CoreIdentity | null = null;
    if (entry.identity === null) throw new DataError(`${where}.identity`, 'must be omitted, not null');
    if (entry.identity !== undefined) {
      identity = parseCoreIdentity(entry.identity, `${where}.identity`);
    }
    const versionText = text(entry.version, `${where}.version`, 1, 512);
    if (versionText === '0.0.0-local') {
      throw new DataError(`${where}.version`, '0.0.0-local is reserved for local development');
    }
    let version: string;
    if (identity === null) {
      if (versionText.length > 64) throw new DataError(`${where}.version`, 'core version exceeds 64 characters');
      version = pattern(versionText, `${where}.version`, SEMVER);
    } else {
      const expected = `${identity.upstream.ref_kind}-${coreRefSlug(identity.upstream.ref_name)}-${coreIdentityDigest(identity)}`;
      if (versionText !== expected) {
        throw new DataError(`${where}.version`, `does not match the provenance digest (expected ${expected})`);
      }
      version = versionText;
    }
    const release_tag = coreReleaseTag(entry.release_tag, `${where}.release_tag`);
    const repo = coreRepo(entry.repo, `${where}.repo`, 'adapter');
    if (identity !== null && identity.adapter.repo !== repo) {
      throw new DataError(`${where}.repo`, 'must match identity.adapter.repo');
    }
    const url = https(entry.url, `${where}.url`);
    const prefix = `${repo}/releases/download/${release_tag}/`;
    if (!url.startsWith(prefix)) {
      throw new DataError(`${where}.url`, `must start with ${prefix}`);
    }
    const asset = url.slice(prefix.length);
    if (
      asset.length === 0 ||
      asset.length > 256 ||
      !asset.endsWith('.zip') ||
      asset === '.' ||
      asset === '..' ||
      !CORE_RELEASE_PART.test(asset)
    ) {
      throw new DataError(`${where}.url`, 'asset name must be a valid .zip release asset');
    }
    const parsed: RuntimeCoreRelease = {
      plugin_id,
      version,
      abi,
      platform,
      url,
      size: integer(entry.size, `${where}.size`, 1, MAX_CORE_PACKAGE_BYTES),
      sha256: pattern(entry.sha256, `${where}.sha256`, SHA256),
      license: boundedSingleLineText(entry.license, `${where}.license`, 1, 128),
      release_tag,
      runtime,
      identity,
      repo,
    };
    const key = `${parsed.plugin_id}/${parsed.platform}/${parsed.version}`;
    if (keys.has(key)) throw new DataError(where, `duplicate release ${key}`);
    keys.add(key);
    if (identity !== null) {
      const sequenceKey = `${parsed.plugin_id}/${identity.release_sequence}`;
      const known = sequences.get(sequenceKey);
      if (known !== undefined && known !== version) {
        throw new DataError(`${where}.identity.release_sequence`, 'is reused with a different version');
      }
      sequences.set(sequenceKey, version);
    }
    return parsed;
  });
}

/**
 * Merges v2 runtime core releases (`v2/cores.json`) with v1/v3 core releases
 * for display on the portal cores page. Entries are deduplicated by
 * `(plugin_id, platform, version)` with v2 runtime packages taking precedence.
 */
export function mergeRuntimeCoreReleases(
  legacyReleases: readonly CoreRelease[],
  runtimeReleases: readonly RuntimeCoreRelease[],
  matrix: readonly MatrixCore[],
): CoreRelease[] {
  const byPlugin = new Map(matrix.map((core) => [core.plugin_id, core]));
  const merged = new Map<string, CoreRelease>();
  for (const release of legacyReleases) {
    merged.set(`${release.plugin_id}/${release.platform}/${release.version}`, release);
  }
  for (const runtime of runtimeReleases) {
    const owner = byPlugin.get(runtime.plugin_id);
    if (!owner) continue;
    merged.set(`${runtime.plugin_id}/${runtime.platform}/${runtime.version}`, {
      plugin_id: runtime.plugin_id,
      display_name: runtime.runtime.display_name,
      implementations: runtime.runtime.implementations,
      family_name: owner.family,
      version: runtime.version,
      abi: runtime.abi,
      platform: runtime.platform,
      url: runtime.url,
      sha256: runtime.sha256,
      size: runtime.size,
      license: runtime.license,
      release_tag: runtime.release_tag,
      repo: runtime.repo,
      identity: runtime.identity,
    });
  }
  return [...merged.values()];
}

/**
 * Parses ShinkiEMU's `build/engine-families.toml` (`shinki.emu.engine_families.v1`),
 * listing every visual novel engine family Manager recognizes during library scans.
 */
export function parseEngineFamilies(value: Json): RecognizedEngine[] {
  const object = record(value, 'build-engine-families.toml');
  only(object, 'build-engine-families.toml', ['schema', 'families']);
  if (object.schema !== ENGINE_FAMILIES_SCHEMA) {
    throw new DataError('build-engine-families.toml.schema', `must be ${ENGINE_FAMILIES_SCHEMA}`);
  }
  const families = record(object.families, 'build-engine-families.toml.families');
  return Object.entries(families)
    .map(([id, rawLabel]) => ({
      id: pattern(id, `build-engine-families.toml.families.${id}`, ENGINE_FAMILY_ID),
      label: boundedSingleLineText(rawLabel, `build-engine-families.toml.families.${id}`, 1, 128),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id, 'en'));
}

function compareNumericText(a: string, b: string): number {
  const x = a.replace(/^0+/, '') || '0';
  const y = b.replace(/^0+/, '') || '0';
  if (x.length !== y.length) return x.length - y.length;
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * SemVer precedence for identity-free core versions. Build metadata is
 * ignored; prerelease identifiers follow the SemVer numeric/lexical rule.
 */
function compareCoreSemVer(a: string, b: string): number {
  const left = SEMVER.exec(a);
  const right = SEMVER.exec(b);
  if (!left || !right) return 0;
  for (let i = 1; i <= 3; i += 1) {
    const order = compareNumericText(left[i], right[i]);
    if (order !== 0) return order;
  }
  const leftPre = left[4];
  const rightPre = right[4];
  if (leftPre === undefined && rightPre === undefined) return 0;
  if (leftPre === undefined) return 1;
  if (rightPre === undefined) return -1;
  const leftParts = leftPre.split('.');
  const rightParts = rightPre.split('.');
  for (let i = 0; i < Math.max(leftParts.length, rightParts.length); i += 1) {
    const x = leftParts[i];
    const y = rightParts[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xNumeric = /^[0-9]+$/.test(x);
    const yNumeric = /^[0-9]+$/.test(y);
    if (xNumeric && yNumeric) {
      const order = compareNumericText(x, y);
      if (order !== 0) return order;
    } else if (xNumeric !== yNumeric) {
      return xNumeric ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Newest first for one core: typed identity releases use their monotonic
 * `release_sequence` (never the text of a tag, branch or hash) and supersede
 * legacy SemVer entries, which stay listed for download.
 */
export function sortCoreReleases(releases: readonly CoreRelease[]): CoreRelease[] {
  return [...releases].sort((a, b) => {
    const left = a.identity;
    const right = b.identity;
    if (left !== null && right === null) return -1;
    if (left === null && right !== null) return 1;
    const order =
      left !== null && right !== null
        ? right.release_sequence - left.release_sequence
        : left === null && right === null
          ? compareCoreSemVer(b.version, a.version)
          : 0;
    return order !== 0 ? order : a.platform < b.platform ? -1 : a.platform > b.platform ? 1 : 0;
  });
}

/** The release the core management page marks as newest under the same rule. */
export function latestCoreRelease(releases: readonly CoreRelease[]): CoreRelease | null {
  return sortCoreReleases(releases)[0] ?? null;
}

function localized(value: Json, where: string, max: number): LocalizedText {
  const object = record(value, where);
  only(object, where, ['zh-CN', 'en', 'ja']);
  const result: LocalizedText = { 'zh-CN': text(object['zh-CN'], `${where}.zh-CN`, 1, max), en: text(object.en, `${where}.en`, 1, max) };
  if (object.ja !== undefined) result.ja = text(object.ja, `${where}.ja`, 1, max);
  return result;
}

export function parsePatches(value: Json, cores: ReadonlySet<string>): LegacyPatchEntry[] {
  const object = record(value, 'patches.json');
  only(object, 'patches.json', ['schema', 'entries']);
  if (object.schema !== PATCHES_SCHEMA) throw new DataError('patches.json.schema', `expected ${PATCHES_SCHEMA}`);
  const ids = new Set<string>();
  return array(object.entries, 'patches.json.entries').map((raw, i) => {
    const where = `patches.json.entries[${i}]`;
    const entry = record(raw, where);
    only(entry, where, [
      'id', 'title', 'version', 'vn_ids', 'release_ids', 'emulators', 'kind', 'source_url', 'license',
      'authorization_url', 'summary', 'issue_url', 'artifact', 'recipe',
    ]);
    const id = pattern(entry.id, `${where}.id`, PLUGIN_ID);
    if (id === '.') throw new DataError(`${where}.id`, 'invalid patch id');
    if (ids.has(id)) throw new DataError(`${where}.id`, `duplicate patch id "${id}"`);
    ids.add(id);
    const version = pattern(entry.version, `${where}.version`, SEMVER);
    const kind = oneOf(entry.kind, `${where}.kind`, PATCH_KINDS);
    const emulators = uniqueList(entry.emulators, `${where}.emulators`, (v, w) => pattern(v, w, PLUGIN_ID));
    for (const emulator of emulators) {
      if (!cores.has(emulator)) throw new DataError(`${where}.emulators`, `unknown core "${emulator}"`);
    }
    let artifact: PatchArtifact | null = null;
    if (entry.artifact !== undefined && entry.artifact !== null) {
      const a = record(entry.artifact, `${where}.artifact`);
      only(a, `${where}.artifact`, ['url', 'sha256', 'size', 'file_name']);
      artifact = {
        url: https(a.url, `${where}.artifact.url`),
        sha256: pattern(a.sha256, `${where}.artifact.sha256`, SHA256),
        size: integer(a.size, `${where}.artifact.size`, 1, MAX_HOSTED_PATCH_BYTES),
        file_name: pattern(a.file_name, `${where}.artifact.file_name`, ASSET),
      };
    }
    let recipe: { script: string } | null = null;
    if (entry.recipe !== undefined && entry.recipe !== null) {
      const r = record(entry.recipe, `${where}.recipe`);
      only(r, `${where}.recipe`, ['script']);
      const script = text(r.script, `${where}.recipe.script`, 1, 256);
      if (!isSafeRelativePath(script) || !script.endsWith('.luau')) {
        throw new DataError(`${where}.recipe.script`, 'must be a safe relative .luau path');
      }
      recipe = { script };
    }
    const parsed: LegacyPatchEntry = {
      id,
      title: localized(entry.title, `${where}.title`, 256),
      version,
      vn_ids: uniqueList(entry.vn_ids, `${where}.vn_ids`, (v, w) => pattern(v, w, VN_ID)),
      release_ids: uniqueList(entry.release_ids, `${where}.release_ids`, (v, w) => pattern(v, w, RELEASE_ID)),
      emulators,
      kind,
      source_url: optionalHttps(entry.source_url, `${where}.source_url`),
      license: text(entry.license, `${where}.license`, 1, 256),
      authorization_url: optionalHttps(entry.authorization_url, `${where}.authorization_url`),
      summary: localized(entry.summary, `${where}.summary`, 2048),
      issue_url: optionalHttps(entry.issue_url, `${where}.issue_url`),
      artifact,
      recipe,
    };
    if (parsed.vn_ids.length === 0) throw new DataError(`${where}.vn_ids`, 'needs at least one VNDB work id');
    if (parsed.emulators.length === 0) throw new DataError(`${where}.emulators`, 'needs at least one core');
    switch (kind) {
      case 'hosted': {
        if (!parsed.authorization_url) throw new DataError(where, 'hosted patch needs authorization_url');
        if (!artifact) throw new DataError(where, 'hosted patch needs an artifact');
        const asset = releaseAsset(artifact.url);
        if (!asset || asset.asset !== artifact.file_name) {
          throw new DataError(
            `${where}.artifact.url`,
            `must be ${RELEASE_DOWNLOAD_PREFIX}<tag>/${artifact.file_name} (conventionally tag patch-${id}-v${version})`,
          );
        }
        if (recipe) throw new DataError(where, 'hosted patch must not carry a recipe');
        break;
      }
      case 'external':
        if (!artifact && !parsed.source_url) throw new DataError(where, 'external patch needs artifact or source_url');
        if (recipe) throw new DataError(where, 'external patch must not carry a recipe');
        break;
      case 'recipe':
        if (!recipe) throw new DataError(where, 'recipe patch needs recipe.script');
        if (artifact) throw new DataError(where, 'recipe patch must not carry an artifact');
        break;
    }
    return parsed;
  });
}

/**
 * Legacy entries name works but no concrete releases (v1 `release_ids` carry
 * no work binding), so they list as work-level patches without releases.
 */
export function legacyPatchView(entry: LegacyPatchEntry): PatchEntry {
  return {
    id: entry.id,
    title: entry.title,
    version: entry.version,
    vn_ids: entry.vn_ids,
    releases: [],
    emulators: entry.emulators,
    source_url: entry.source_url,
    license: entry.license,
    authorization_url: entry.authorization_url,
    summary: entry.summary,
    issue_url: entry.issue_url,
    recipe: entry.recipe,
    downloads: [],
  };
}

function recipeScript(value: Json, where: string): { script: string } {
  const r = record(value, where);
  only(r, where, ['script']);
  const script = text(r.script, `${where}.script`, 1, 256);
  if (!isSafeRelativePath(script) || !script.endsWith('.luau')) {
    throw new DataError(`${where}.script`, 'must be a safe relative .luau path');
  }
  return { script };
}

/** Declared downloads of a v2 script: absent or empty means none; each is an HTTPS URL with digest and size. */
function patchDownloads(value: Json, where: string): PatchDownload[] {
  if (value === undefined) return [];
  const downloads = array(value, where).map((raw, i) => {
    const at = `${where}[${i}]`;
    const d = record(raw, at);
    only(d, at, ['url', 'sha256', 'size']);
    return {
      url: https(d.url, `${at}.url`),
      sha256: pattern(d.sha256, `${at}.sha256`, SHA256),
      size: integer(d.size, `${at}.size`, 1, MAX_HOSTED_PATCH_BYTES),
    };
  });
  if (new Set(downloads.map((d) => d.url)).size !== downloads.length) throw new DataError(where, 'repeats a url');
  return downloads;
}

function patchRelease(value: Json, where: string): PatchRelease {
  const object = record(value, where);
  only(object, where, ['release_id', 'vn_id', 'title', 'edition', 'game_version', 'fingerprints']);
  const fingerprints = array(object.fingerprints, `${where}.fingerprints`).map((raw, i) => {
    const at = `${where}.fingerprints[${i}]`;
    const f = record(raw, at);
    only(f, at, ['path', 'size', 'sha256']);
    const path = text(f.path, `${at}.path`, 1, 1024);
    if (!isSafeFingerprintPath(path)) throw new DataError(`${at}.path`, 'must be a safe relative path');
    return { path, size: integer(f.size, `${at}.size`, 0), sha256: pattern(f.sha256, `${at}.sha256`, SHA256) };
  });
  if (fingerprints.length === 0) throw new DataError(`${where}.fingerprints`, 'needs at least one file');
  if (new Set(fingerprints.map((f) => f.path)).size !== fingerprints.length) {
    throw new DataError(`${where}.fingerprints`, 'repeats a path');
  }
  return {
    release_id: pattern(object.release_id, `${where}.release_id`, RELEASE_ID),
    vn_id: pattern(object.vn_id, `${where}.vn_id`, VN_ID),
    title: localized(object.title, `${where}.title`, 256),
    edition: text(object.edition, `${where}.edition`, 1, 128),
    game_version:
      object.game_version === undefined || object.game_version === null
        ? null
        : text(object.game_version, `${where}.game_version`, 1, 64),
    fingerprints,
  };
}

/** Merge v3-only recipes into an independently validated older feed. */
export function mergeV3PatchCatalog(base: Json, extra: Json, cores: readonly RuntimeCoreRelease[]) {
  const known = new Set(cores.flatMap((row) => row.runtime.implementations.map((impl) => impl.plugin_id)));
  // Validate the new references before adding IDs from the already validated older catalog.
  const added = parsePatchesV2(extra, known);
  const original = record(base, 'patches-v2.json');
  const previous = array(original.entries, 'patches-v2.json.entries');
  for (const entry of previous) {
    for (const id of array(record(entry, 'patch').emulators, 'emulators')) {
      known.add(pattern(id, 'emulator', PLUGIN_ID));
    }
  }
  const combined = { ...original, entries: [...previous, ...array(record(extra, 'v3 patches').entries, 'entries')] };
  const patches = parsePatchesV2(combined, known);
  return { combined, added, patches };
}

/**
 * `patches-v2.json`: every patch is a reviewed recipe bound to concrete
 * releases. A release shared by several patches must be described
 * identically everywhere, since the portal shows one card per release.
 */
export function parsePatchesV2(value: Json, cores: ReadonlySet<string>): PatchEntry[] {
  const object = record(value, 'patches-v2.json');
  only(object, 'patches-v2.json', ['schema', 'entries']);
  if (object.schema !== PATCHES_V2_SCHEMA) throw new DataError('patches-v2.json.schema', `expected ${PATCHES_V2_SCHEMA}`);
  const ids = new Set<string>();
  const releases = new Map<string, { where: string; json: string }>();
  return array(object.entries, 'patches-v2.json.entries').map((raw, i) => {
    const where = `patches-v2.json.entries[${i}]`;
    const entry = record(raw, where);
    only(entry, where, [
      'id', 'title', 'version', 'emulators', 'source_url', 'license', 'authorization_url', 'summary', 'issue_url',
      'recipe', 'releases', 'downloads',
    ]);
    const id = pattern(entry.id, `${where}.id`, PLUGIN_ID);
    if (id === '.') throw new DataError(`${where}.id`, 'invalid patch id');
    if (ids.has(id)) throw new DataError(`${where}.id`, `duplicate patch id "${id}"`);
    ids.add(id);
    const emulators = uniqueList(entry.emulators, `${where}.emulators`, (v, w) => pattern(v, w, PLUGIN_ID));
    if (emulators.length === 0) throw new DataError(`${where}.emulators`, 'needs at least one core');
    for (const emulator of emulators) {
      if (!cores.has(emulator)) throw new DataError(`${where}.emulators`, `unknown core "${emulator}"`);
    }
    const bound = array(entry.releases, `${where}.releases`).map((r, j) => patchRelease(r, `${where}.releases[${j}]`));
    if (bound.length === 0) throw new DataError(`${where}.releases`, 'needs at least one release');
    if (new Set(bound.map((r) => r.release_id)).size !== bound.length) {
      throw new DataError(`${where}.releases`, 'repeats a release_id');
    }
    bound.forEach((release, j) => {
      const json = JSON.stringify(release);
      const seen = releases.get(release.release_id);
      if (seen && seen.json !== json) {
        throw new DataError(`${where}.releases[${j}]`, `describes ${release.release_id} differently from ${seen.where}`);
      }
      if (!seen) releases.set(release.release_id, { where: `${where}.releases[${j}]`, json });
    });
    return {
      id,
      title: localized(entry.title, `${where}.title`, 256),
      version: pattern(entry.version, `${where}.version`, SEMVER),
      vn_ids: [...new Set(bound.map((r) => r.vn_id))],
      releases: bound,
      emulators,
      source_url: optionalHttps(entry.source_url, `${where}.source_url`),
      license: text(entry.license, `${where}.license`, 1, 256),
      authorization_url: optionalHttps(entry.authorization_url, `${where}.authorization_url`),
      summary: localized(entry.summary, `${where}.summary`, 2048),
      issue_url: optionalHttps(entry.issue_url, `${where}.issue_url`),
      recipe: recipeScript(entry.recipe, `${where}.recipe`),
      downloads: patchDownloads(entry.downloads, `${where}.downloads`),
    };
  });
}

export const BUILD_CORES_SCHEMA = 'shinki.emu.build_cores.v2';
export const BUILD_TARGETS_SCHEMA = 'shinki.emu.build_targets.v1';
/** Written by `xtask site prepare` (`xtask/src/versions.rs`). */
export const CORE_VERSIONS_SCHEMA = 'shinki.portal.core_versions.v2';

/** Targets whose Manager package carries signed iOS Frameworks (ShinkiEMU `apple::ios_frameworks::TARGETS`). */
const IOS_FRAMEWORK_TARGETS: readonly string[] = ['aarch64-apple-ios', 'aarch64-apple-ios-sim', 'x86_64-apple-ios'];
/** OpenHarmony targets and the HAP ABI an `ohos_hap` recipe selects for each. */
const OHOS_HAP_ABIS: Readonly<Record<string, string>> = {
  'aarch64-unknown-linux-ohos': 'arm64-v8a',
  'x86_64-unknown-linux-ohos': 'x86_64',
};

/** Which targets an `ohos_hap` recipe bundles: both ABIs unless `abis` restricts them. */
function ohosHapTargets(value: Json, where: string): string[] {
  const recipe = record(value, where);
  text(recipe.library, `${where}.library`, 1, 256);
  const abis =
    recipe.abis === undefined
      ? Object.values(OHOS_HAP_ABIS)
      : uniqueList(recipe.abis, `${where}.abis`, (abi, w) => oneOf(abi, w, Object.values(OHOS_HAP_ABIS)));
  if (abis.length === 0) throw new DataError(`${where}.abis`, 'selects no ABI');
  return Object.keys(OHOS_HAP_ABIS).filter((triple) => abis.includes(OHOS_HAP_ABIS[triple]));
}

/** A `core-versions.json` field that must be present, possibly as null. */
function present(object: Record<string, Json>, key: string, where: string): Json {
  if (!(key in object)) throw new DataError(`${where}.${key}`, 'is missing');
  return object[key];
}

/**
 * Reads the parsed ShinkiEMU `build/targets.toml` and `build/cores.toml`
 * (`build_cores.v2`), the single build/release inventory, together with
 * `core-versions.json`. A core with `[cores.attribution]` is a third-party
 * adapter: `core-versions.json` names its organization fork, the commit the
 * Manager pins (`build/core-producers.toml`) and the readable label of that
 * snapshot. Other cores are first-party, published from their owner
 * repository; their version is the newest indexed catalog release, or null
 * before one exists. `ios_framework` and `ohos_hap` mark the targets where a
 * core ships inside the Manager package. The private OpenHarmony simulator QA
 * target is never published and is left out. Fields the site does not render
 * (licenses, Android policies, tools, runners) are ignored so build-only
 * additions do not break the portal; every rendered field is validated.
 */
export function parseBuildInventory(targetsValue: Json, coresValue: Json, versionsValue: Json): BuildInventory {
  const versionsFile = record(versionsValue, 'core-versions.json');
  only(versionsFile, 'core-versions.json', ['schema', 'cores']);
  if (versionsFile.schema !== CORE_VERSIONS_SCHEMA) {
    throw new DataError('core-versions.json.schema', `expected ${CORE_VERSIONS_SCHEMA}`);
  }
  const versions = record(versionsFile.cores, 'core-versions.json.cores');
  const targetsFile = record(targetsValue, 'build-targets.toml');
  if (targetsFile.schema !== BUILD_TARGETS_SCHEMA) {
    throw new DataError('build-targets.toml.schema', `expected ${BUILD_TARGETS_SCHEMA}`);
  }
  const targetList = array(targetsFile.targets, 'build-targets.toml.targets');
  if (targetList.length === 0) throw new DataError('build-targets.toml.targets', 'target list is empty');
  const seenTriples = new Set<string>();
  // Non-empty `blocked` blocks the Manager and every core on that target,
  // overriding `manager_supported` and each core's per-target state.
  const targetBlocked = new Map<string, string>();
  const targets: BuildTarget[] = [];
  targetList.forEach((raw, i) => {
    const where = `build-targets.toml.targets[${i}]`;
    const t = record(raw, where);
    const triple = pattern(t.triple, `${where}.triple`, TRIPLE);
    if (seenTriples.has(triple)) throw new DataError(`${where}.triple`, `duplicate target "${triple}"`);
    seenTriples.add(triple);
    if (typeof t.manager_supported !== 'boolean') throw new DataError(`${where}.manager_supported`, 'expected a boolean');
    const managerBlocked = text(t.manager_blocked ?? '', `${where}.manager_blocked`, 0, 1024);
    if (!t.manager_supported && managerBlocked === '') {
      throw new DataError(`${where}.manager_blocked`, 'unsupported Manager target needs a reason');
    }
    const blocked = text(t.blocked ?? '', `${where}.blocked`, 0, 1024);
    const platform = oneOf(t.platform, `${where}.platform`, PLATFORMS);
    const variant = oneOf(t.variant, `${where}.variant`, VARIANTS);
    const architecture = oneOf(t.architecture, `${where}.architecture`, ARCHITECTURES);
    if (platform === 'ohos' && variant === 'simulator') {
      if (t.runner !== 'local-only' || t.manager_supported || t.manager_local_build === true) {
        throw new DataError(where, 'a private QA target cannot be scheduled or published');
      }
      return;
    }
    if (blocked !== '') targetBlocked.set(triple, blocked);
    targets.push({
      triple,
      platform,
      architecture,
      variant,
      manager:
        blocked !== ''
          ? { target: triple, status: 'blocked', reason: blocked }
          : t.manager_supported
            ? { target: triple, status: 'supported', reason: null }
            : { target: triple, status: 'blocked', reason: managerBlocked },
    });
  });
  const triples = targets.map((target) => target.triple);

  const coresFile = record(coresValue, 'build-cores.toml');
  if (coresFile.schema !== BUILD_CORES_SCHEMA) {
    throw new DataError('build-cores.toml.schema', `expected ${BUILD_CORES_SCHEMA}`);
  }
  const coreList = array(coresFile.cores, 'build-cores.toml.cores');
  if (coreList.length === 0) throw new DataError('build-cores.toml.cores', 'core inventory is empty');
  const ids = new Set<string>();
  const logicalIds = new Set<string>();
  const cores = coreList.map((raw, i): MatrixCore => {
    const where = `build-cores.toml.cores[${i}]`;
    const core = record(raw, where);
    const plugin_id = pattern(core.id, `${where}.id`, PLUGIN_ID);
    if (ids.has(plugin_id) || logicalIds.has(plugin_id)) throw new DataError(`${where}.id`, `duplicate core "${plugin_id}"`);
    ids.add(plugin_id);
    const logical_cores: LogicalCore[] = array(core.logical_cores ?? [], `${where}.logical_cores`).map((rawLogical, j) => {
      const lw = `${where}.logical_cores[${j}]`;
      const logical = record(rawLogical, lw);
      only(logical, lw, ['id', 'family_id', 'family_name']);
      const id = pattern(logical.id, `${lw}.id`, PLUGIN_ID);
      if (ids.has(id) || logicalIds.has(id)) throw new DataError(`${lw}.id`, `duplicate core "${id}"`);
      logicalIds.add(id);
      return {
        id,
        family_id: text(logical.family_id, `${lw}.family_id`, 1, 128),
        family_name: text(logical.family_name, `${lw}.family_name`, 1, 128),
      };
    });
    const targetName = (value: Json, w: string) => {
      const triple = pattern(value, w, TRIPLE);
      if (!triples.includes(triple)) throw new DataError(w, `target "${triple}" is not a published target of build-targets.toml`);
      return triple;
    };
    const supported = uniqueList(core.supported_targets, `${where}.supported_targets`, targetName);
    const status: Record<string, MatrixTarget> = {};
    for (const triple of supported) status[triple] = { target: triple, status: 'supported', reason: null };
    array(core.blocked ?? [], `${where}.blocked`).forEach((rawBlocked, j) => {
      const w = `${where}.blocked[${j}]`;
      const blocked = record(rawBlocked, w);
      const triple = targetName(blocked.target, `${w}.target`);
      if (status[triple]) throw new DataError(`${w}.target`, `target "${triple}" is listed twice`);
      status[triple] = { target: triple, status: 'blocked', reason: text(blocked.reason, `${w}.reason`, 1, 1024) };
    });
    const missing = triples.filter((triple) => !status[triple]);
    if (missing.length > 0) throw new DataError(where, `no supported/blocked status for ${missing.join(', ')}`);
    // Validate legacy recipes. Only reviewed release assets establish mobile availability.
    if (core.ios_framework !== undefined && typeof core.ios_framework !== 'boolean') {
      throw new DataError(`${where}.ios_framework`, 'expected a boolean');
    }
    const bundled = [
      ...(core.ios_framework === true ? IOS_FRAMEWORK_TARGETS : []),
      ...(core.ohos_hap === undefined ? [] : ohosHapTargets(core.ohos_hap, `${where}.ohos_hap`)),
    ].filter((triple) => triples.includes(triple));
    for (const triple of bundled) {
      if (supported.includes(triple)) throw new DataError(where, `${triple} is both a standalone and a bundled target`);
    }
    for (const [triple, reason] of targetBlocked) status[triple] = { target: triple, status: 'blocked', reason };
    const publishBlocked = text(core.publish_blocked ?? '', `${where}.publish_blocked`, 0, 1024);
    const common = {
      core: text(core.display_name, `${where}.display_name`, 1, 128),
      plugin_id,
      family: text(core.family_name, `${where}.family_name`, 1, 128),
      license: text(core.license, `${where}.license`, 1, 256),
      logical_cores,
      publish_blocked: publishBlocked === '' ? null : publishBlocked,
      targets: triples.map((triple) => status[triple]),
    };

    const versionWhere = `core-versions.json.cores.${plugin_id}`;
    const entry = record(versions[plugin_id], versionWhere);
    only(entry, versionWhere, ['repo', 'rev', 'version', 'release']);
    const repo = coreRepo(present(entry, 'repo', versionWhere), `${versionWhere}.repo`, 'adapter');
    const designated = designatedCoreRepo(plugin_id);
    if (designated !== null && repo !== designated) throw new DataError(`${versionWhere}.repo`, `must be ${designated}`);
    const revValue = present(entry, 'rev', versionWhere);
    const versionValue = present(entry, 'version', versionWhere);
    const releaseValue = present(entry, 'release', versionWhere);

    if (core.attribution !== undefined) {
      const attributionWhere = `${where}.attribution`;
      const attribution = record(core.attribution, attributionWhere);
      only(attribution, attributionWhere, ['adapter_branch', 'release_sequence', 'upstream_identity']);
      if (releaseValue !== null) throw new DataError(`${versionWhere}.release`, 'must be null for a third-party core');
      const identity: CoreIdentity = {
        upstream: parseCoreUpstream(attribution.upstream_identity, `${attributionWhere}.upstream_identity`),
        adapter: {
          repo,
          branch: coreRefName(attribution.adapter_branch, `${attributionWhere}.adapter_branch`),
          commit: pattern(revValue, `${versionWhere}.rev`, CORE_COMMIT),
        },
        release_sequence: integer(
          attribution.release_sequence,
          `${attributionWhere}.release_sequence`,
          1,
          CORE_RELEASE_SEQUENCE_MAX,
        ),
      };
      const label = coreIdentityLabel(identity);
      if (versionValue !== label) throw new DataError(`${versionWhere}.version`, `must be ${label}`);
      return {
        ...common,
        version: label,
        revision: identity.adapter.commit,
        revision_repo: repo,
        repo,
        release: null,
        upstream: identity.upstream.repo,
        adapter_branch: identity.adapter.branch,
        identity,
      };
    }

    if (releaseValue === null) {
      if (revValue !== null || versionValue !== null) {
        throw new DataError(versionWhere, 'rev and version must be null without a catalog release');
      }
      return { ...common, version: null, revision: null, revision_repo: null, repo, release: null, upstream: null, adapter_branch: null, identity: null };
    }
    const releaseWhere = `${versionWhere}.release`;
    const releaseRecord = record(releaseValue, releaseWhere);
    only(releaseRecord, releaseWhere, ['repo', 'tag']);
    const releaseRepo = present(releaseRecord, 'repo', releaseWhere);
    if (releaseRepo !== repo && releaseRepo !== SHINKIEMU_REPO) {
      throw new DataError(`${releaseWhere}.repo`, `must be ${repo} or ${SHINKIEMU_REPO}`);
    }
    const version = pattern(text(versionValue, `${versionWhere}.version`, 1, 64), `${versionWhere}.version`, SEMVER);
    const tag = coreReleaseTag(present(releaseRecord, 'tag', releaseWhere), `${releaseWhere}.tag`);
    // Same rule as the producer: an owner repository tags the bare version, the
    // ShinkiEMU monorepo tagged `core-<plugin slug>-v<version>`.
    const expectedTag =
      releaseRepo === SHINKIEMU_REPO ? `core-${plugin_id.toLowerCase().replace(/[._]/g, '-')}-v${version}` : version;
    if (tag !== expectedTag) throw new DataError(`${releaseWhere}.tag`, `must be ${expectedTag}`);
    return {
      ...common,
      version,
      revision: pattern(revValue, `${versionWhere}.rev`, COMMIT),
      revision_repo: releaseRepo,
      repo,
      release: { repo: releaseRepo, tag },
      upstream: null,
      adapter_branch: null,
      identity: null,
    };
  });
  const unknown = Object.keys(versions).filter((id) => !ids.has(id));
  if (unknown.length > 0) throw new DataError('core-versions.json.cores', `unknown cores ${unknown.join(', ')}`);
  return { targets, cores };
}

/** All valid core plugin IDs accepted by compatibility reports and patches, including logical cores. */
export function allCorePluginIds(matrix: readonly MatrixCore[]): Set<string> {
  const known = new Set<string>();
  for (const core of matrix) {
    known.add(core.plugin_id);
    for (const logical of core.logical_cores) known.add(logical.id);
  }
  return known;
}

/**
 * Each first-party core version must be the newest release of that core in
 * the catalog the portal lists, hosted at the recorded repository and tag.
 */
export function checkCoreCatalogVersions(matrix: readonly MatrixCore[], releases: readonly CoreRelease[]): void {
  for (const core of matrix) {
    const { release } = core;
    if (release === null) continue;
    const where = `core-versions.json.cores.${core.plugin_id}`;
    const own = releases.filter((entry) => entry.plugin_id === core.plugin_id);
    if (!own.some((entry) => entry.version === core.version && entry.release_tag === release.tag && entry.repo === release.repo)) {
      throw new DataError(`${where}.release`, `${release.repo} ${release.tag} (${core.version}) is not in the core catalog`);
    }
    if (latestCoreRelease(own)?.version !== core.version) {
      throw new DataError(`${where}.version`, `is not the newest catalog release of ${core.plugin_id}`);
    }
  }
}

export function parseSources(value: Json): SiteSources {
  const object = record(value, 'site-sources.json');
  only(object, 'site-sources.json', [
    'roukaku_commit',
    'shinkiemu_commit',
    'metadata_commit',
    'manager_release_tag',
    'generated_at',
    'metadata_v2',
  ]);
  const generated_at = text(object.generated_at, 'site-sources.json.generated_at', 1, 64);
  if (Number.isNaN(Date.parse(generated_at))) {
    throw new DataError('site-sources.json.generated_at', 'must be an ISO 8601 timestamp');
  }
  const metadata_v2 = object.metadata_v2 === undefined ? false : object.metadata_v2;
  if (typeof metadata_v2 !== 'boolean') {
    throw new DataError('site-sources.json.metadata_v2', 'must be a boolean');
  }
  return {
    roukaku_commit: pattern(object.roukaku_commit, 'site-sources.json.roukaku_commit', COMMIT),
    shinkiemu_commit: pattern(object.shinkiemu_commit, 'site-sources.json.shinkiemu_commit', COMMIT),
    metadata_commit: pattern(object.metadata_commit, 'site-sources.json.metadata_commit', COMMIT),
    manager_release_tag:
      object.manager_release_tag === null
        ? null
        : pattern(object.manager_release_tag, 'site-sources.json.manager_release_tag', MANAGER_TAG),
    generated_at: new Date(generated_at).toISOString(),
    metadata_v2,
  };
}

export const VNDB_TITLES_SCHEMA = 'shinki.portal.vndb_titles.v1';
export const MANAGER_RELEASE_SCHEMA = 'shinki.portal.manager_release.v1';
/** A Manager release tag: the bare SemVer, or the `manager-v<version>` form of releases up to 0.1.0-beta.10. */
const MANAGER_TAG = /^(manager-v)?[0-9][0-9A-Za-z.+-]{0,63}$/;

function parseVndbCover(value: Json | undefined, where: string): VndbCover | null {
  if (value === undefined || value === null) return null;
  const obj = record(value, where);
  only(obj, where, ['url', 'width', 'height', 'sensitive']);
  const url = optionalHttps(obj.url, `${where}.url`);
  if (!url || !url.startsWith('https://t.vndb.org/')) {
    throw new DataError(`${where}.url`, 'must be an HTTPS URL on t.vndb.org');
  }
  const width = integer(obj.width, `${where}.width`, 1, 4096);
  const height = integer(obj.height, `${where}.height`, 1, 4096);
  let sensitive = false;
  if (obj.sensitive !== undefined) {
    if (typeof obj.sensitive !== 'boolean') throw new DataError(`${where}.sensitive`, 'must be a boolean');
    sensitive = obj.sensitive;
  }
  return { url, width, height, sensitive };
}

function titleMap(
  value: Json,
  where: string,
  id: RegExp,
  required: ReadonlySet<string>,
  allowCover: boolean,
): Record<string, VndbTitle> {
  const object = record(value, where);
  const out: Record<string, VndbTitle> = {};
  const allowed = allowCover ? ['title', 'alttitle', 'cover'] : ['title', 'alttitle'];
  for (const [key, entry] of Object.entries(object)) {
    pattern(key, `${where} key`, id);
    const item = record(entry, `${where}.${key}`);
    only(item, `${where}.${key}`, allowed);
    out[key] = {
      title: text(item.title, `${where}.${key}.title`, 1, 512),
      alttitle: optionalText(item.alttitle, `${where}.${key}.alttitle`, 1, 512),
      cover: allowCover ? parseVndbCover(item.cover, `${where}.${key}.cover`) : null,
    };
  }
  for (const key of required) {
    if (!(key in out)) throw new DataError(where, `no VNDB title for ${key}`);
  }
  return out;
}

/** VNDB titles for every referenced work and release; a missing one fails the build. */
export function parseVndbTitles(value: Json, vnIds: ReadonlySet<string>, releaseIds: ReadonlySet<string>): VndbTitles {
  const object = record(value, 'vndb.json');
  only(object, 'vndb.json', ['schema', 'vn', 'release']);
  if (object.schema !== VNDB_TITLES_SCHEMA) throw new DataError('vndb.json.schema', `must be ${VNDB_TITLES_SCHEMA}`);
  return {
    vn: titleMap(object.vn, 'vndb.json.vn', VN_ID, vnIds, true),
    release: titleMap(object.release, 'vndb.json.release', RELEASE_ID, releaseIds, false),
  };
}

export const VNDB_COVERAGE_SCHEMA = 'shinki.portal.vndb_coverage.v1';
/**
 * Families whose VNDB releases carry no engine label, so `xtask site prepare`
 * has no count to publish. Leaf's Windows releases in scope have none, and
 * AQUAPLUS Engine (the PS3 ports) is a different engine, not a proxy.
 */
const UNCOUNTED_FAMILIES: readonly string[] = ['Leaf'];

/**
 * VNDB release counts for the engine families of `build/cores.toml` (written
 * by `xtask site prepare`). Every family needs a count except the explicitly
 * uncounted ones, which are left out rather than shown as zero. A missing or
 * extra family, a family with no releases, or counts above the denominator
 * fail the build.
 */
export function parseVndbCoverage(value: Json, families: readonly string[]): VndbCoverage {
  const where = 'vndb-coverage.json';
  const object = record(value, where);
  only(object, where, [
    'schema',
    'fetched_at',
    'total_vns',
    'engine_vns',
    'supported_engine_vns',
    'engine_releases',
    'families',
  ]);
  if (object.schema !== VNDB_COVERAGE_SCHEMA) throw new DataError(`${where}.schema`, `must be ${VNDB_COVERAGE_SCHEMA}`);
  const fetched_at = text(object.fetched_at, `${where}.fetched_at`, 1, 64);
  if (Number.isNaN(Date.parse(fetched_at))) throw new DataError(`${where}.fetched_at`, 'must be an ISO 8601 timestamp');
  const total_vns = integer(object.total_vns, `${where}.total_vns`, 1);
  const engine_vns = integer(object.engine_vns, `${where}.engine_vns`, 1);
  const supported_engine_vns = integer(object.supported_engine_vns, `${where}.supported_engine_vns`, 1);
  if (engine_vns > total_vns) {
    throw new DataError(`${where}.engine_vns`, `works with an engine (${engine_vns}) exceed total VNDB works (${total_vns})`);
  }
  if (supported_engine_vns > engine_vns) {
    throw new DataError(
      `${where}.supported_engine_vns`,
      `supported-engine works (${supported_engine_vns}) exceed works with an engine (${engine_vns})`,
    );
  }
  const engine_releases = integer(object.engine_releases, `${where}.engine_releases`, 1);
  const engines = new Set<string>();
  const entries = array(object.families, `${where}.families`).map((raw, i): FamilyCoverage => {
    const w = `${where}.families[${i}]`;
    const entry = record(raw, w);
    only(entry, w, ['family', 'engines', 'releases']);
    const family = text(entry.family, `${w}.family`, 1, 128);
    const strings = uniqueList(entry.engines, `${w}.engines`, (item, iw) => text(item, iw, 1, 128));
    if (strings.length === 0) throw new DataError(`${w}.engines`, 'needs at least one VNDB engine string');
    for (const engine of strings) {
      if (engines.has(engine)) throw new DataError(`${w}.engines`, `"${engine}" is mapped to two families`);
      engines.add(engine);
    }
    return { family, engines: strings, releases: integer(entry.releases, `${w}.releases`, 1) };
  });
  const listed = entries.map((entry) => entry.family);
  const duplicate = listed.find((family, i) => listed.indexOf(family) !== i);
  if (duplicate !== undefined) throw new DataError(`${where}.families`, `duplicate family "${duplicate}"`);
  const missing = families.filter((family) => !listed.includes(family) && !UNCOUNTED_FAMILIES.includes(family));
  if (missing.length > 0) throw new DataError(`${where}.families`, `no counts for ${missing.join(', ')}`);
  const extra = listed.filter((family) => !families.includes(family));
  if (extra.length > 0) throw new DataError(`${where}.families`, `not in build-cores.toml: ${extra.join(', ')}`);
  const total = entries.reduce((sum, entry) => sum + entry.releases, 0);
  if (total > engine_releases) {
    throw new DataError(`${where}.engine_releases`, `family counts (${total}) exceed releases with an engine (${engine_releases})`);
  }
  return {
    fetched_at: new Date(fetched_at).toISOString(),
    total_vns,
    engine_vns,
    supported_engine_vns,
    engine_releases,
    families: entries,
    total,
  };
}

/**
 * Platform packages of a Manager release; source bundles, redistribution
 * archives and iOS Simulator test builds do not match. Releases tagged with
 * the bare version name their binaries `ShinkiEMU-Manager-<version>-…`: a Windows
 * ZIP, a Linux AppImage (ZIP in older releases), one Universal DMG, one APK, a
 * self-re-sign iOS device IPA and an experimental test-signed OpenHarmony HAP.
 * Earlier `manager-v<version>` releases used `shinki-emu-manager-manager-
 * <version>-…` with per-architecture macOS ZIPs and iOS test ZIPs.
 */
function classifyAsset(name: string, version: string, legacy: boolean): Pick<ManagerAsset, 'platform' | 'architecture' | 'variant'> | null {
  const prefix = legacy ? `shinki-emu-manager-manager-${version}-` : `ShinkiEMU-Manager-${version}-`;
  if (!name.startsWith(prefix)) return null;
  const rest = name.slice(prefix.length);
  if (rest === 'android-universal.apk') return { platform: 'android', architecture: 'universal', variant: null };
  if (rest === 'ios-aarch64-device-sideload.ipa') return { platform: 'ios', architecture: 'aarch64', variant: 'device' };
  if (rest === 'ohos-aarch64-debug-test-signed.hap') return { platform: 'ohos', architecture: 'aarch64', variant: 'device' };
  if (!legacy && rest === 'linux-x86_64.AppImage') return { platform: 'linux', architecture: 'x86_64', variant: null };
  if (!legacy && rest === 'macos-universal.dmg') return { platform: 'macos', architecture: 'universal', variant: null };
  if (legacy && rest === 'ios-aarch64-device-test.zip') return { platform: 'ios', architecture: 'aarch64', variant: 'device' };
  const desktop = (legacy ? /^(windows|linux|macos)-(x86_64|aarch64)\.zip$/ : /^(windows|linux)-(x86_64|aarch64)\.zip$/).exec(rest);
  if (desktop) return { platform: desktop[1] as Platform, architecture: desktop[2] as Architecture, variant: null };
  return null;
}

export function parseManagerRelease(value: Json, expectedTag: string | null): ManagerRelease | null {
  const object = record(value, 'manager-release.json');
  only(object, 'manager-release.json', ['schema', 'release']);
  if (object.schema !== MANAGER_RELEASE_SCHEMA) {
    throw new DataError('manager-release.json.schema', `must be ${MANAGER_RELEASE_SCHEMA}`);
  }
  if (object.release === null) {
    if (expectedTag !== null) throw new DataError('manager-release.json', `missing release ${expectedTag}`);
    return null;
  }
  const where = 'manager-release.json.release';
  const release = record(object.release, where);
  only(release, where, ['tag', 'version', 'prerelease', 'published_at', 'html_url', 'assets']);
  const tag = pattern(release.tag, `${where}.tag`, MANAGER_TAG);
  if (tag !== expectedTag) throw new DataError(`${where}.tag`, `${tag} does not match site-sources.json (${expectedTag})`);
  const version = pattern(release.version, `${where}.version`, SEMVER);
  const legacy = tag.startsWith('manager-v');
  if (tag !== (legacy ? `manager-v${version}` : version)) throw new DataError(`${where}.version`, `does not match tag ${tag}`);
  if (typeof release.prerelease !== 'boolean') throw new DataError(`${where}.prerelease`, 'must be a boolean');
  const published_at = text(release.published_at, `${where}.published_at`, 1, 64);
  if (Number.isNaN(Date.parse(published_at))) throw new DataError(`${where}.published_at`, 'must be an ISO 8601 timestamp');
  const html_url = https(release.html_url, `${where}.html_url`);
  if (html_url !== `${SHINKIEMU_REPO}/releases/tag/${tag}`) throw new DataError(`${where}.html_url`, 'must be the release page');
  const assets: ManagerAsset[] = [];
  array(release.assets, `${where}.assets`).forEach((value, i) => {
    const at = `${where}.assets[${i}]`;
    const asset = record(value, at);
    only(asset, at, ['name', 'url', 'size', 'sha256']);
    const name = pattern(asset.name, `${at}.name`, ASSET);
    const url = https(asset.url, `${at}.url`);
    if (url !== `${RELEASE_DOWNLOAD_PREFIX}${tag}/${name}`) throw new DataError(`${at}.url`, 'must be this release download');
    const kind = classifyAsset(name, version, legacy);
    if (!kind) return;
    if (assets.some((other) => other.platform === kind.platform && other.architecture === kind.architecture && other.variant === kind.variant)) {
      throw new DataError(`${at}.name`, `second ${kind.platform} ${kind.architecture} package`);
    }
    assets.push({
      name,
      url,
      size: integer(asset.size, `${at}.size`, 1, MAX_CORE_PACKAGE_BYTES * 4),
      sha256: asset.sha256 === null ? null : pattern(asset.sha256, `${at}.sha256`, SHA256),
      ...kind,
    });
  });
  if (!legacy && assets.length === 0) throw new DataError(`${where}.assets`, `no ShinkiEMU-Manager-${version}- package`);
  return { tag, version, prerelease: release.prerelease, published_at: new Date(published_at).toISOString(), html_url, assets };
}
