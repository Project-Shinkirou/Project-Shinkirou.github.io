// Prepares every build input for Astro:
// - validates the ShinkiEMU metadata snapshot (index hashes, schemas) and writes
//   the normalized `src/generated/site-data.json` read by the pages;
// - copies exactly the indexed snapshot files to `public/data/shinkiemu/v1/` and
//   (when `metadata_v2` is enabled) `public/data/shinkiemu/v2/` so the deployed
//   pages and published data come from one snapshot, and writes the validated
//   source record to `public/data/shinkiemu/site-sources.json`;
// - imports the RoukakuEngine and ShinkiEMU markdown docs into the Starlight
//   content collection.
//
// Environment:
//   SHINKI_DATA_DIR     v1 metadata snapshot, plus site-sources.json, vndb.json,
//                       vndb-coverage.json, manager-release.json,
//                       core-versions.json (core source repositories, pinned
//                       revisions and catalog versions from
//                       `xtask site prepare`) and verbatim copies of ShinkiEMU
//                       build/targets.toml and build/cores.toml as
//                       build-targets.toml and build-cores.toml
//   SHINKI_DATA_V2_DIR  v2 runtime metadata snapshot emitted by
//                       `cargo xtask metadata build-runtime` when enabled by
//                       `site-sources.json` (`metadata_v2: true`)
//   ROUKAKU_DOCS_DIR    RoukakuEngine docs/ tree with zh-cn/, en/ and ja/
//   SHINKIEMU_DOCS_DIR  ShinkiEMU docs/ tree with zh-cn/, en/ and ja/
//   SITE_PRODUCTION=1   required inputs must be set; synthetic fixtures are refused
// Unset inputs fall back to fixtures/synthetic/ outside production.

import { createHash } from 'node:crypto';
import { mergeCatalogInventory } from '../src/lib/catalog-inventory.ts';
import { applyNativeAssets } from '../src/lib/native-assets.ts';
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import GithubSlugger from 'github-slugger';
import { parse as parseToml } from 'smol-toml';
import {
  CORE_CATALOG_FILES,
  DataError,
  ROUKAKU_REPO,
  SHINKIEMU_REPO,
  allCorePluginIds,
  checkCoreCatalogVersions,
  isSafeRelativePath,
  mergeRuntimeCoreReleases,
  latestCoreRelease,
  coreIdentityLabel,
  parseCompatibility,
  parseCoreRepositoryV2,
  parseCoreRepositoryV3,
  parseCores,
  parseEngineFamilies,
  parseIndex,
  parseBuildInventory,
  parseManagerRelease,
  parseVndbCoverage,
  parseVndbTitles,
  legacyPatchView,
  parsePatches,
  parsePatchesV2,
  parseSources,
  type RuntimeCoreRelease,
  type SiteData,
  type SiteSources,
} from '../src/lib/site-data.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(root, 'fixtures', 'synthetic');
const SYNTHETIC_MARKER = 'SYNTHETIC';
const LOCALES = ['zh-cn', 'en', 'ja'] as const;
const REQUIRED_DATA_FILES = ['compatibility.json', 'cores.json', 'patches.json'];
const V2_FORBIDDEN_DATA_FILES = ['cores-v2.json', 'cores-v3.json'];
const production = process.env.SITE_PRODUCTION === '1';
let synthetic = false;

function fail(message: string): never {
  console.error(`prebuild: ${message}`);
  process.exit(1);
}

/** Resolves an input directory from `env`, or the synthetic fixture outside production. */
function inputDir(env: string, fixture: string): string {
  const configured = process.env[env];
  let dir: string;
  if (configured === undefined || configured === '') {
    if (production) fail(`SITE_PRODUCTION=1 requires ${env}; synthetic fixtures are never deployed.`);
    dir = path.join(fixtures, fixture);
    console.warn(`prebuild: ${env} is unset; using synthetic fixture ${path.relative(root, dir)}`);
  } else {
    dir = path.resolve(configured);
  }
  let real: string;
  try {
    real = realpathSync(dir);
  } catch {
    fail(`${env} directory does not exist: ${dir}`);
  }
  if (!lstatSync(real).isDirectory()) fail(`${env} is not a directory: ${dir}`);
  const isFixture = real === realpathSync(fixtures) || real.startsWith(realpathSync(fixtures) + path.sep);
  const marked = readdirSync(real).includes(SYNTHETIC_MARKER);
  if (isFixture || marked) {
    if (production) fail(`${env} points at synthetic test data (${dir}); refusing a production build.`);
    synthetic = true;
  }
  return real;
}

/** Reads a regular file inside `dir`; links and reparse points are refused. */
function readInside(dir: string, relative: string): Buffer {
  const file = path.join(dir, ...relative.split('/'));
  let current = dir;
  for (const segment of relative.split('/')) {
    current = path.join(current, segment);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) throw new DataError(relative, 'file is missing');
    if (stat.isSymbolicLink()) throw new DataError(relative, 'links are not accepted');
  }
  if (!lstatSync(file).isFile()) throw new DataError(relative, 'not a regular file');
  return readFileSync(file);
}

function parseJson(bytes: Buffer, where: string): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    throw new DataError(where, `invalid JSON (${(error as Error).message})`);
  }
}

function parseTomlFile(bytes: Buffer, where: string): unknown {
  try {
    return parseToml(bytes.toString('utf8'));
  } catch (error) {
    throw new DataError(where, `invalid TOML (${(error as Error).message})`);
  }
}

/** Validated site data plus the exact indexed snapshot bytes to publish. */
interface LoadedSnapshot {
  data: SiteData;
  files: Map<string, Buffer>;
}

function loadData(dataDir: string): LoadedSnapshot {
  const index = parseIndex(parseJson(readInside(dataDir, 'index.json'), 'index.json'));
  const files = new Map<string, Buffer>();
  for (const file of index.files) {
    const bytes = readInside(dataDir, file.path);
    if (bytes.length !== file.size) throw new DataError(file.path, `size ${bytes.length} != indexed ${file.size}`);
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
      throw new DataError(file.path, 'sha256 does not match index.json');
    }
    files.set(file.path, bytes);
  }
  for (const required of REQUIRED_DATA_FILES) {
    if (!files.has(required)) throw new DataError('index.json', `${required} is not indexed`);
  }
  const json = (name: string) => parseJson(files.get(name) ?? readInside(dataDir, name), name);
  const inventory = parseBuildInventory(
    parseTomlFile(readInside(dataDir, 'build-targets.toml'), 'build-targets.toml'),
    parseTomlFile(readInside(dataDir, 'build-cores.toml'), 'build-cores.toml'),
    json('core-versions.json'),
  );
  const knownPackages = new Set(inventory.cores.map((core) => core.plugin_id));
  const knownPlugins = allCorePluginIds(inventory.cores);
  const sources = parseSources(json('site-sources.json'));
  // New consumers read the newest indexed core catalog: v3 adds releases from
  // each core's designated owner repository; v2 and v1 stay published,
  // monorepo-only, for older Managers and are read only when no newer file is
  // indexed. An indexed file that fails validation fails the build.
  const coreCatalog = CORE_CATALOG_FILES.find((name) => files.has(name));
  if (coreCatalog === undefined) throw new DataError('index.json', 'no core catalog is indexed');
  const cores = parseCores(json(coreCatalog), knownPackages, coreCatalog);
  const engineFamiliesPath = path.join(dataDir, 'build-engine-families.toml');
  const recognized_engines = lstatSync(engineFamiliesPath, { throwIfNoEntry: false })?.isFile()
    ? parseEngineFamilies(parseTomlFile(readInside(dataDir, 'build-engine-families.toml'), 'build-engine-families.toml'))
    : [];
  const compatibility = parseCompatibility(
    json(files.has('compatibility-v5.json') ? 'compatibility-v5.json' : 'compatibility.json'),
    knownPlugins,
  );
  if (process.env.SHINKI_DATA_V3_DIR) {
    const dir = path.resolve(process.env.SHINKI_DATA_V3_DIR);
    const catalog = parseCoreRepositoryV3(parseJson(readInside(dir, 'cores.json'), 'cores.json'));
    const plugins = new Set(catalog.map((row) => row.plugin_id));
    const reports = parseCompatibility(parseJson(readInside(dir, 'compatibility-v5.json'), 'compatibility-v5.json'), plugins);
    for (const report of reports) {
      if (!catalog.some((row) => row.plugin_id === report.emulator && row.version === report.emulator_version &&
          row.platform === `${report.platform}-${report.architecture}`)) fail('v3 report has no matching release');
    }
    compatibility.push(...reports);
  }
  // Legacy patches.json stays published and validated for older Managers; the
  // page lists the additive v2 catalog, or the v1 entries until a snapshot has one.
  const legacyPatches = parsePatches(json('patches.json'), knownPlugins);
  const patches = files.has('patches-v2.json')
    ? parsePatchesV2(json('patches-v2.json'), knownPlugins)
    : legacyPatches.map(legacyPatchView);
  // Fetched by `xtask site prepare`; not part of the indexed metadata snapshot.
  const titles = parseVndbTitles(
    json('vndb.json'),
    new Set([...compatibility.map((entry) => entry.vn_id), ...patches.flatMap((patch) => patch.vn_ids)]),
    new Set([
      ...compatibility.map((entry) => entry.release_id),
      ...patches.flatMap((patch) => patch.releases.map((release) => release.release_id)),
    ]),
  );
  const coverage = parseVndbCoverage(
    json('vndb-coverage.json'),
    [...new Set(inventory.cores.map((core) => core.family)), ...(synthetic ? [] : [
      'AliceSoft System 3.5–3.9', 'AI5WIN', 'Yuka System', 'AliceSoft System4.X', 'NScripter / ONScripter',
    ])],
  );
  const data: SiteData = {
    synthetic,
    index: {
      generated_at_unix_ms: index.generated_at_unix_ms,
      source_commit: index.source_commit,
      file_count: index.files.length,
    },
    sources,
    titles,
    coverage,
    manager_release: parseManagerRelease(json('manager-release.json'), sources.manager_release_tag),
    compatibility,
    cores,
    patches,
    targets: inventory.targets,
    matrix: inventory.cores,
    recognized_engines,
  };
  files.set('index.json', readInside(dataDir, 'index.json'));
  return { data, files };
}

/** Validated v2 runtime metadata snapshot bytes to publish under `/data/shinkiemu/v2/`. */
interface LoadedRuntimeSnapshot {
  files: Map<string, Buffer>;
  runtimeCores: RuntimeCoreRelease[];
}

function loadRuntimeData(
  dataV2Dir: string,
  expectedCommit: string,
  knownPlugins: ReadonlySet<string>,
): LoadedRuntimeSnapshot {
  const indexBytes = readInside(dataV2Dir, 'index.json');
  const index = parseIndex(parseJson(indexBytes, 'v2/index.json'));
  if (index.source_commit !== expectedCommit) {
    throw new DataError(
      'v2/index.json.source_commit',
      `${index.source_commit} does not match v1 index (${expectedCommit})`,
    );
  }
  const files = new Map<string, Buffer>();
  for (const file of index.files) {
    const bytes = readInside(dataV2Dir, file.path);
    if (bytes.length !== file.size) {
      throw new DataError(`v2/${file.path}`, `size ${bytes.length} != indexed ${file.size}`);
    }
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
      throw new DataError(`v2/${file.path}`, 'sha256 does not match v2/index.json');
    }
    files.set(file.path, bytes);
  }
  for (const required of REQUIRED_DATA_FILES) {
    if (!files.has(required)) throw new DataError('v2/index.json', `${required} is not indexed`);
  }
  for (const forbidden of V2_FORBIDDEN_DATA_FILES) {
    if ([...files.keys()].some((name) => name.toLowerCase() === forbidden)) {
      throw new DataError('v2/index.json', `legacy file ${forbidden} must not be indexed in v2`);
    }
  }
  const json = (name: string) => parseJson(files.get(name)!, `v2/${name}`);
  const runtimeCores = parseCoreRepositoryV2(json('cores.json'));
  const v2KnownPlugins = new Set(knownPlugins);
  for (const core of runtimeCores) {
    v2KnownPlugins.add(core.plugin_id);
    for (const impl of core.runtime.implementations) v2KnownPlugins.add(impl.plugin_id);
  }
  parseCompatibility(
    json(files.has('compatibility-v5.json') ? 'compatibility-v5.json' : 'compatibility.json'),
    v2KnownPlugins,
  );
  parsePatches(json('patches.json'), v2KnownPlugins);
  if (files.has('patches-v2.json')) {
    parsePatchesV2(json('patches-v2.json'), v2KnownPlugins);
  }
  files.set('index.json', indexBytes);
  return { files, runtimeCores };
}

/**
 * Publishes exactly the indexed v1 snapshot under `v1/`, the indexed v2
 * runtime snapshot under `v2/` (when enabled), and the validated source record
 * beside them at `/data/shinkiemu/site-sources.json`. The Pages workflow
 * fetches that record to compare deployed product commits; it stays outside
 * `v1/` and `v2/` so each snapshot directory matches its index.
 */
function writePublishedSnapshot(
  v1Files: Map<string, Buffer>,
  v2Files: Map<string, Buffer> | null,
  sources: SiteSources,
): RuntimeCoreRelease[] {
  let verified: RuntimeCoreRelease[] = [];
  const dataRoot = path.join(root, 'public', 'data', 'shinkiemu');
  rmSync(dataRoot, { recursive: true, force: true });
  const writeTree = (subdir: string, files: Map<string, Buffer>) => {
    const out = path.join(dataRoot, subdir);
    for (const [relative, bytes] of files) {
      const target = path.join(out, ...relative.split('/'));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    }
  };
  writeTree('v1', v1Files);
  if (process.env.SHINKI_DATA_V3_DIR) {
    const dir = path.resolve(process.env.SHINKI_DATA_V3_DIR);
    const index = readInside(dir, 'index.json');
    const meta = parseIndex(parseJson(index, 'index.json'));
    const data = readInside(dir, 'cores.json');
    if (!synthetic && meta.source_commit !== sources.metadata_commit) fail('wrong v3 source revision');
    const file = meta.files.find((item) => item.path === 'cores.json');
    const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
    if (!file || data.length !== file.size || sha(data) !== file.sha256) fail('invalid v3 snapshot');
    const catalog = parseCoreRepositoryV3(parseJson(data, 'cores.json'));
    if (!v2Files || (!synthetic && !v2Files.has('presets.json'))) fail('missing runtime metadata');
    const files = new Map(v2Files);
    files.delete('index.json');
    files.delete('cores-v2.json');
    files.delete('cores-v3.json');
    files.set('cores.json', data);
    const reports = JSON.parse(readInside(dir, 'compatibility-v5.json').toString('utf8'));
    const native = JSON.parse((files.get('compatibility-v5.json') ?? files.get('compatibility.json')!).toString('utf8'));
    const combined = { ...native, schema: reports.schema, entries: [...native.entries, ...reports.entries] };
    // Check duplicate keys across both feeds before publishing the merged database.
    const plugins = new Set(catalog.map((row) => row.plugin_id));
    for (const entry of native.entries) plugins.add(entry.emulator);
    parseCompatibility(combined, plugins);
    files.set('compatibility-v5.json', Buffer.from(JSON.stringify(combined)));
    const snapshot = { ...meta, generated_at_unix_ms: native.generated_at_unix_ms,
      files: [...files].map(([path, bytes]) => ({ path, size: bytes.length, sha256: sha(bytes) })) };
    const published = Buffer.from(JSON.stringify(snapshot));
    parseIndex(snapshot);
    files.set('index.json', published);
    for (const [name, bytes] of [...files]) files.set('snapshots/' + sha(published) + '/' + name, bytes);
    for (const row of catalog) {
      if (row.platform !== 'web-wasm32') continue;
      const name = 'assets/' + row.sha256 + '.zip';
      const bytes = readInside(dir, name);
      if (bytes.length !== row.size || sha(bytes) !== row.sha256) fail('Web asset mismatch');
      files.set(name, bytes);
    }
    writeTree('v3', files);
    verified = catalog;
  }
  if (v2Files !== null) {
    writeTree('v2', v2Files);
  }
  writeFileSync(path.join(dataRoot, 'site-sources.json'), JSON.stringify(sources, null, 2) + '\n');
  return verified;
}

// Bind the matrix to reviewed releases. Platform availability conveys no game test result.
function applyWebReleases(site: SiteData, rows: RuntimeCoreRelease[]) {
  const pins: Record<string, {repo: string; tag: string; commit: string; sha256: string; targets: string[]; core?: string; family?: string; family_id?: string}> =
    JSON.parse(readInside(root, 'build/web-producers.json').toString('utf8'));
  site.web_builds ??= [];
  for (const [plugin, pin] of Object.entries(pins)) {
    const batch = rows.filter(r => r.plugin_id === plugin && r.release_tag === pin.tag);
    const web = batch.find(r => r.platform === 'web-wasm32');
    const win = batch.find(r => r.platform === 'windows-x86_64');
    const existing = site.matrix.find(core => core.plugin_id === plugin);
    const family = plugin === 'NP2kai' ? 'NEC PC-98' : plugin === 'ppsspp' ? 'Sony PSP' : existing?.family ?? pin.family;
    const familyId = plugin === 'NP2kai' ? 'pc98' : plugin === 'ppsspp' ? 'psp' : pin.family_id ?? web?.runtime.implementations[0]?.family_id;
    if (!web || !win || !family || !familyId || (existing && existing.repo !== pin.repo) ||
        !/^[a-f0-9]{40}$/.test(pin.commit) || web.sha256 !== pin.sha256 ||
        JSON.stringify(batch.map(r => r.runtime.target).sort()) !== JSON.stringify(pin.targets) ||
        batch.some(r => r.repo !== pin.repo || r.version !== web.version || r.license !== web.license ||
          (r.identity ? r.identity.adapter.commit !== pin.commit : !plugin.startsWith('shinki.emu.') || r.version !== pin.tag) ||
          r.runtime.implementations.length !== 1 || r.runtime.implementations[0]?.plugin_id !== plugin ||
          r.runtime.implementations[0]?.family_id !== familyId)) fail('Invalid reviewed release for ' + plugin);
    const identity = web.identity;
    const current = {
      version: identity ? coreIdentityLabel(identity) : web.version, revision: pin.commit,
      revision_repo: pin.repo, repo: pin.repo, release: identity ? null : {repo: pin.repo, tag: pin.tag},
      upstream: identity?.upstream.repo ?? null, adapter_branch: identity?.adapter.branch ?? null,
      license: web.license, identity,
    };
    if (existing) {
      Object.assign(existing, current);
      if (pin.core) existing.core = pin.core;
      for (const target of existing.targets) {
        if (pin.targets.includes(target.target)) {
          target.status = 'supported';
          target.reason = null;
        } else if (target.status === 'supported') fail('Missing release target ' + target.target);
      }
    }
    else site.matrix.push({
      ...current, plugin_id: plugin, core: pin.core ?? win.runtime.display_name, family,
      logical_cores: [], publish_blocked: null, static_manager_targets: [],
      targets: batch.filter(row => row.platform !== 'web-wasm32')
        .map(row => ({target: row.runtime.target, status: 'supported' as const, reason: null})),
    });
    site.cores = mergeRuntimeCoreReleases(site.cores, batch, site.matrix);
    site.web_builds.push({plugin_id: plugin, target: web.runtime.target, commit: pin.commit});
  }
  checkCoreCatalogVersions(site.matrix, site.cores);
}

/** Merges native v3 releases for cores without a Web producer pin. */
function applyCatalogReleases(site: SiteData, rows: RuntimeCoreRelease[]) {
  const webPinned = new Set(Object.keys(
    JSON.parse(readInside(root, 'build/web-producers.json').toString('utf8')),
  ));
  const nativeRows = rows.filter((row) => !webPinned.has(row.plugin_id));
  if (!nativeRows.length) return;
  mergeCatalogInventory(site, nativeRows);
  for (const core of site.matrix) {
    if (core.identity !== null || webPinned.has(core.plugin_id)) continue;
    const latest = latestCoreRelease(site.cores.filter((release) => release.plugin_id === core.plugin_id));
    if (!latest) continue;
    core.version = latest.version;
    core.release = { repo: latest.repo, tag: latest.release_tag };
  }
  checkCoreCatalogVersions(site.matrix, site.cores);
}

interface DocsSource {
  env: string;
  fixture: string;
  repo: string;
  commit: string;
  /** Route segment under `/<locale>/`. */
  route: string;
}

const MARKDOWN = /\.(md|mdx)$/i;

function listFiles(dir: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) fail(`docs: links are not accepted (${relative})`);
    if (entry.isDirectory()) out.push(...listFiles(dir, relative));
    else if (entry.isFile()) out.push(relative);
  }
  return out;
}

/** Route slug for a markdown file, matching Astro's glob loader id generation. */
function docSlug(relative: string): string {
  const slugger = new GithubSlugger();
  return relative
    .replace(MARKDOWN, '')
    .split('/')
    .map((segment) => {
      slugger.reset();
      return slugger.slug(segment);
    })
    .join('/')
    .replace(/(^|\/)index$/, '');
}

/** First paragraph of `body` as plain text, cut at a sentence end near 160 characters. */
function summary(body: string): string | undefined {
  let fenced = false;
  const lines: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced || /^\s*(```|~~~)/.test(line)) {
      if (lines.length) break;
      continue;
    }
    if (!line.trim()) {
      if (lines.length) break;
      continue;
    }
    // Headings, lists, tables, quotes, HTML and imports are not prose.
    if (/^\s*([#>|<*+-]|\d+\.\s|import\s)/.test(line)) {
      if (lines.length) break;
      continue;
    }
    lines.push(line.trim());
  }
  if (!lines.length) return undefined;
  const text = lines
    .join(' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= 160) return text;
  const cut = text.slice(0, 160);
  const end = Math.max(...['。', '. ', '！', '？'].map((mark) => cut.lastIndexOf(mark)));
  return end >= 40 ? cut.slice(0, end + 1).trim() : `${cut.trimEnd()}…`;
}

/**
 * Normalizes frontmatter for Starlight. Starlight renders `title` as the page
 * H1, so a leading "# " heading in the body is dropped (and becomes the title
 * when frontmatter has none). A missing `description` is taken from the first
 * paragraph so every page has its own meta description. `order` sets the
 * sidebar position when the page does not choose one.
 */
function withFrontmatter(source: string, where: string, order?: number): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  const fields = frontmatter ? frontmatter[1] : '';
  let body = frontmatter ? source.slice(frontmatter[0].length) : source;
  const heading = /^(?:[ \t]*\r?\n)*#[ \t]+(.+?)[ \t#]*\r?\n/.exec(body);
  if (heading) body = body.slice(heading[0].length).replace(/^(?:[ \t]*\r?\n)+/, '');
  const extra: string[] = [];
  if (!/^title\s*:/m.test(fields)) {
    if (!heading) fail(`docs: ${where} needs a title frontmatter field or a leading "# " heading`);
    extra.push(`title: ${JSON.stringify(heading[1])}`);
  }
  if (!/^description\s*:/m.test(fields)) {
    const description = summary(body);
    if (description) extra.push(`description: ${JSON.stringify(description)}`);
  }
  if (order !== undefined && !/^sidebar\s*:/m.test(fields)) extra.push(`sidebar: { order: ${order} }`);
  return `---\n${[...extra, ...(fields ? [fields] : [])].join('\n')}\n---\n${body}`;
}

/** Sidebar order for release notes: newest version first. */
function releaseOrder(files: string[]): Map<string, number> {
  const releases = files
    .filter((file) => MARKDOWN.test(file) && file.startsWith('releases/'))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return new Map(releases.map((file, i) => [file, i + 1]));
}

/**
 * Rewrites relative markdown links: links to docs pages become site routes,
 * links leaving the language tree become GitHub links at the pinned commit.
 * Fenced code blocks are left untouched.
 */
function rewriteLinks(
  source: string,
  where: { locale: string; file: string; pages: Set<string> },
  docs: DocsSource,
): string {
  let fenced = false;
  return source
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return line.replace(/\]\(([^)\s]+)(\s+"[^"]*")?\)/g, (match, target: string, titlePart: string | undefined) => {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('/')) return match;
        const [pathPart, hash = ''] = target.split('#', 2);
        const fromDir = path.posix.dirname(where.file);
        const resolved = path.posix.normalize(path.posix.join(fromDir, pathPart));
        const anchor = hash ? `#${hash}` : '';
        let href: string;
        if (!resolved.startsWith('../') && resolved !== '..') {
          if (!MARKDOWN.test(resolved)) return match;
          if (!where.pages.has(resolved)) fail(`docs: ${where.locale}/${where.file} links to missing page ${target}`);
          const slug = docSlug(resolved);
          href = `/${where.locale}/${docs.route}/${slug ? slug + '/' : ''}${anchor}`;
        } else {
          // `<repo>/docs/<locale>/<file>`: resolve against the repository root.
          const repoPath = path.posix.normalize(path.posix.join('docs', where.locale, fromDir, pathPart));
          if (repoPath.startsWith('..')) fail(`docs: ${where.locale}/${where.file} links outside the repository: ${target}`);
          href = `${docs.repo}/blob/${docs.commit}/${repoPath}${anchor}`;
        }
        return `](${href}${titlePart ?? ''})`;
      });
    })
    .join('\n');
}

function importDocs(docs: DocsSource, contentRoot: string): number {
  const dir = inputDir(docs.env, docs.fixture);
  const perLocale = new Map<string, string[]>();
  for (const locale of LOCALES) {
    const localeDir = path.join(dir, locale);
    if (!lstatSync(localeDir, { throwIfNoEntry: false })?.isDirectory()) {
      fail(`${docs.env} must contain a ${locale}/ directory (${dir})`);
    }
    const files = listFiles(localeDir);
    for (const file of files) {
      if (!isSafeRelativePath(file)) fail(`docs: unsafe file name ${locale}/${file}`);
    }
    if (!files.includes('index.md') && !files.includes('index.mdx')) fail(`docs: ${docs.env}/${locale}/index.md is required`);
    perLocale.set(locale, files);
  }
  // zh-cn is the default locale: Starlight falls back to it for missing
  // translated pages, but a page that exists only in a translation would have
  // no zh-cn route.
  const zhPages = new Set((perLocale.get('zh-cn') ?? []).filter((f) => MARKDOWN.test(f)).map(docSlug));
  for (const locale of LOCALES.filter((l) => l !== 'zh-cn')) {
    for (const file of perLocale.get(locale) ?? []) {
      if (MARKDOWN.test(file) && !zhPages.has(docSlug(file))) {
        fail(`docs: ${docs.env}/${locale}/${file} has no zh-cn counterpart`);
      }
    }
  }
  let count = 0;
  for (const locale of LOCALES) {
    const files = perLocale.get(locale) ?? [];
    const pages = new Set(files.filter((f) => MARKDOWN.test(f)));
    const order = releaseOrder(files);
    for (const file of files) {
      const source = path.join(dir, locale, ...file.split('/'));
      const target = path.join(contentRoot, locale, ...docs.route.split('/'), ...file.split('/'));
      mkdirSync(path.dirname(target), { recursive: true });
      if (MARKDOWN.test(file)) {
        const text = readFileSync(source, 'utf8').replace(/^\uFEFF/, '');
        const page = withFrontmatter(text, `${locale}/${file}`, order.get(file));
        writeFileSync(target, rewriteLinks(page, { locale, file, pages }, docs));
        count += 1;
      } else {
        writeFileSync(target, readFileSync(source));
      }
    }
  }
  return count;
}



async function main(): Promise<void> {
  const dataDir = inputDir('SHINKI_DATA_DIR', 'data');
  let loaded: LoadedSnapshot;
  try {
    loaded = loadData(dataDir);
  } catch (error) {
    if (error instanceof DataError) fail(`invalid ShinkiEMU data in ${dataDir}: ${error.message}`);
    throw error;
  }
  const { sources } = loaded.data;
  let loadedV2: LoadedRuntimeSnapshot | null = null;
  if (sources.metadata_v2) {
    const dataV2Dir = inputDir('SHINKI_DATA_V2_DIR', 'data-v2');
    try {
      loadedV2 = loadRuntimeData(
        dataV2Dir,
        loaded.data.index.source_commit,
        allCorePluginIds(loaded.data.matrix),
      );
    } catch (error) {
      if (error instanceof DataError) fail(`invalid ShinkiEMU v2 data in ${dataV2Dir}: ${error.message}`);
      throw error;
    }
  } else if (process.env.SHINKI_DATA_V2_DIR !== undefined && process.env.SHINKI_DATA_V2_DIR !== '') {
    fail('SHINKI_DATA_V2_DIR is set, but site-sources.json has metadata_v2=false.');
  }

  if (loadedV2 !== null) {
    loaded.data.cores = mergeRuntimeCoreReleases(loaded.data.cores, loadedV2.runtimeCores, loaded.data.matrix);
  }
  try {
    checkCoreCatalogVersions(loaded.data.matrix, loaded.data.cores);
  } catch (error) {
    if (error instanceof DataError) fail(`invalid ShinkiEMU data in ${dataDir}: ${error.message}`);
    throw error;
  }

  const contentRoot = path.join(root, 'src', 'content', 'docs');
  rmSync(contentRoot, { recursive: true, force: true });
  const pages =
    importDocs(
      { env: 'ROUKAKU_DOCS_DIR', fixture: 'roukaku-docs', repo: ROUKAKU_REPO, commit: sources.roukaku_commit, route: 'roukaku/docs' },
      contentRoot,
    ) +
    importDocs(
      { env: 'SHINKIEMU_DOCS_DIR', fixture: 'shinkiemu-docs', repo: SHINKIEMU_REPO, commit: sources.shinkiemu_commit, route: 'shinkiemu/docs' },
      contentRoot,
    );

  // `synthetic` may have been set by a docs or v2 input after the v1 data was loaded.
  loaded.data.synthetic = synthetic;
  const releases = writePublishedSnapshot(loaded.files, loadedV2?.files ?? null, sources);
  if (!synthetic && releases.length) {
    applyCatalogReleases(loaded.data, releases);
    applyWebReleases(loaded.data, releases);
    applyNativeAssets(loaded.data.matrix, JSON.parse(readInside(root, 'build/assembly-producers.json').toString('utf8')));
  }
  const generated = path.join(root, 'src', 'generated');
  mkdirSync(generated, { recursive: true });
  writeFileSync(path.join(generated, 'site-data.json'), JSON.stringify(loaded.data, null, 2) + '\n');

  const { data } = loaded;
  console.log(
    `prebuild: ${data.compatibility.length} compatibility reports, ${data.cores.length} core releases, ` +
      `${data.patches.length} patches, ${data.matrix.length} cores in matrix, ${pages} docs pages` +
      (loadedV2 !== null ? `, v2 metadata (${loadedV2.runtimeCores.length} runtime releases)` : ', v2 metadata disabled') +
      (data.recognized_engines.length > 0 ? `, ${data.recognized_engines.length} recognized engine families` : '') +
      (synthetic ? ' [SYNTHETIC — not for deployment]' : ''),
  );
}

await main();
