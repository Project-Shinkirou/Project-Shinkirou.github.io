// Behaviour edges of the portal data contract that pages rely on. Run with
// `npm test` (Node's built-in runner; Node strips the TypeScript types).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { localizedText } from '../src/lib/i18n.ts';
import { readFileSync } from 'node:fs';
import { parse as parseToml } from 'smol-toml';
import { managerDownloads } from '../src/lib/platforms.ts';
import {
  BUILD_CORES_SCHEMA,
  BUILD_TARGETS_SCHEMA,
  COMPATIBILITY_SCHEMA,
  COMPATIBILITY_V5_SCHEMA,
  CORES_SCHEMA,
  CORES_V2_SCHEMA,
  CORES_V3_SCHEMA,
  CORE_ABI_V3,
  CORE_REPOSITORY_V2_SCHEMA,
  CORE_VERSIONS_SCHEMA,
  PATCHES_V2_SCHEMA,
  RELEASE_DOWNLOAD_PREFIX,
  VNDB_COVERAGE_SCHEMA,
  VNDB_TITLES_SCHEMA,
  allCorePluginIds,
  checkCoreCatalogVersions,
  coreReleaseLabel,
  designatedCoreRepo,
  isCoreId,
  latestCoreRelease,
  parseBuildInventory,
  parseCompatibility,
  parseCoreRepositoryV2,
  parseCoreRepositoryV3,
  parseCores,
  parseIndex,
  parseManagerRelease,
  parsePatches,
  parsePatchesV2,
  mergeV3PatchCatalog,
  parseSources,
  legacyPatchView,
  parseVndbCoverage,
  parseVndbTitles,
  sortCoreReleases,
  type CoreIdentity,
  type ManagerRelease,
} from '../src/lib/site-data.ts';

const FORK_REV = 'a'.repeat(40);
const OWNED_REV = 'b'.repeat(40);
const ORG = 'https://github.com/Project-Shinkirou/';
const IOS_BUNDLED = 'Bundled as a signed iOS Manager framework; standalone core packages are not supported.';
const HAP_BUNDLED = 'Bundled as a signed OHOS Manager HAP library; standalone core packages are not supported.';

const targets = {
  schema: BUILD_TARGETS_SCHEMA,
  targets: [
    { triple: 'x86_64-pc-windows-msvc', platform: 'windows', architecture: 'x86_64', variant: 'desktop', manager_supported: true },
    { triple: 'aarch64-apple-ios', platform: 'ios', architecture: 'aarch64', variant: 'device', manager_supported: true },
    {
      triple: 'aarch64-unknown-linux-ohos', platform: 'ohos', architecture: 'aarch64', variant: 'device',
      runner: 'local-only', manager_supported: true, manager_local_build: true,
    },
    {
      triple: 'x86_64-unknown-linux-ohos', platform: 'ohos', architecture: 'x86_64', variant: 'simulator',
      runner: 'local-only', manager_supported: false, manager_blocked: 'Simulator HAP is local QA only.',
    },
  ],
};

type InventoryCore = Record<string, unknown>;

function cores(): { schema: string; cores: InventoryCore[] } {
  return {
    schema: BUILD_CORES_SCHEMA,
    cores: [
      {
        id: 'rfvp',
        family_id: 'fvp',
        display_name: 'RFVP',
        family_name: 'FVP',
        license: 'MPL-2.0',
        supported_targets: ['x86_64-pc-windows-msvc'],
        ios_framework: true,
        android_dynamic: { minimum_release: 4, requires_context: true },
        attribution: {
          adapter_branch: 'fix/sakura-font',
          release_sequence: 4,
          upstream_identity: { repo: 'https://github.com/xmoezzz/rfvp', ref_kind: 'tag', ref_name: '0.7.0', commit: '1'.repeat(40) },
        },
        blocked: [
          { target: 'aarch64-apple-ios', reason: IOS_BUNDLED },
          { target: 'aarch64-unknown-linux-ohos', reason: 'No OHOS adapter.' },
        ],
      },
      {
        id: 'shinki.emu.musica',
        family_id: 'musica',
        display_name: 'Shinki Musica',
        family_name: 'Musica',
        license: 'MIT OR Apache-2.0',
        supported_targets: ['x86_64-pc-windows-msvc'],
        ohos_hap: { library: 'libshinki_emu_core_musica.so', abis: ['arm64-v8a'] },
        blocked: [
          { target: 'aarch64-apple-ios', reason: 'No signed iOS Framework.' },
          { target: 'aarch64-unknown-linux-ohos', reason: HAP_BUNDLED },
        ],
      },
    ],
  };
}

type VersionEntry = { repo: string; rev: string | null; version: string | null; release: { repo: string; tag: string } | null };

function versions(): { schema: string; cores: Record<string, VersionEntry> } {
  return {
    schema: CORE_VERSIONS_SCHEMA,
    cores: {
      rfvp: { repo: `${ORG}rfvp`, rev: FORK_REV, version: '0.7.0@111111111111 (adapter aaaaaaaaaaaa)', release: null },
      'shinki.emu.musica': {
        repo: `${ORG}shinki-emu-musica`,
        rev: OWNED_REV,
        version: '0.1.0-beta.6',
        release: { repo: `${ORG}shinki-emu-musica`, tag: '0.1.0-beta.6' },
      },
    },
  };
}

test('legacy mobile recipes alone do not enable iOS or OpenHarmony targets', () => {
  const inventory = parseBuildInventory(targets, cores(), versions());
  assert.deepEqual(inventory.targets.map((target) => target.triple), [
    'x86_64-pc-windows-msvc',
    'aarch64-apple-ios',
    'aarch64-unknown-linux-ohos',
  ]);
  const [rfvp, musica] = inventory.cores;
  assert.deepEqual(rfvp.targets, [
    { target: 'x86_64-pc-windows-msvc', status: 'supported', reason: null },
    { target: 'aarch64-apple-ios', status: 'blocked', reason: IOS_BUNDLED },
    { target: 'aarch64-unknown-linux-ohos', status: 'blocked', reason: 'No OHOS adapter.' },
  ]);
  assert.deepEqual(musica.targets.map((target) => target.status), ['supported', 'blocked', 'blocked']);
});

test('a bundled core is not available where the Manager itself is blocked, and cannot also be standalone there', () => {
  const blockedIos = {
    ...targets,
    targets: targets.targets.map((target) =>
      target.triple === 'aarch64-apple-ios' ? { ...target, manager_supported: false, manager_blocked: 'No signed iOS Manager.' } : target,
    ),
  };
  const [rfvp] = parseBuildInventory(blockedIos, cores(), versions()).cores;
  assert.equal(rfvp.targets[1].status, 'blocked');
  const inventory = cores();
  inventory.cores[0].supported_targets = ['x86_64-pc-windows-msvc', 'aarch64-apple-ios'];
  inventory.cores[0].blocked = [{ target: 'aarch64-unknown-linux-ohos', reason: 'No OHOS adapter.' }];
  assert.throws(() => parseBuildInventory(targets, inventory, versions()), /aarch64-apple-ios is both a standalone and a bundled target/);
});

test('cores describe only published targets', () => {
  const inventory = cores();
  (inventory.cores[1].blocked as unknown[]).push({ target: 'x86_64-unknown-linux-ohos', reason: 'QA only' });
  assert.throws(() => parseBuildInventory(targets, inventory, versions()), /not a published target/);
});

test('third-party cores carry the reviewed fork pin; first-party cores carry their owner repo and catalog release', () => {
  const [rfvp, musica] = parseBuildInventory(targets, cores(), versions()).cores;
  assert.equal(rfvp.repo, `${ORG}rfvp`);
  assert.equal(rfvp.revision, FORK_REV);
  assert.equal(rfvp.revision_repo, `${ORG}rfvp`);
  assert.equal(rfvp.release, null);
  assert.equal(rfvp.upstream, 'https://github.com/xmoezzz/rfvp');
  assert.equal(rfvp.adapter_branch, 'fix/sakura-font');
  assert.deepEqual(rfvp.identity?.adapter, { repo: `${ORG}rfvp`, branch: 'fix/sakura-font', commit: FORK_REV });
  assert.equal(rfvp.identity?.release_sequence, 4);
  assert.equal(rfvp.version, '0.7.0@111111111111 (adapter aaaaaaaaaaaa)');
  assert.equal(musica.repo, `${ORG}shinki-emu-musica`);
  assert.equal(musica.version, '0.1.0-beta.6');
  assert.equal(musica.revision, OWNED_REV);
  assert.deepEqual(musica.release, { repo: `${ORG}shinki-emu-musica`, tag: '0.1.0-beta.6' });
  assert.equal(musica.revision_repo, `${ORG}shinki-emu-musica`);
  assert.equal(musica.upstream, null);
  assert.equal(musica.identity, null);
});

test('a first-party core without a catalog release has no version, revision or release', () => {
  const file = versions();
  file.cores['shinki.emu.musica'] = { repo: `${ORG}shinki-emu-musica`, rev: null, version: null, release: null };
  const [, musica] = parseBuildInventory(targets, cores(), file).cores;
  assert.equal(musica.version, null);
  assert.equal(musica.revision, null);
  assert.equal(musica.revision_repo, null);
  assert.equal(musica.release, null);
  file.cores['shinki.emu.musica'].rev = OWNED_REV;
  assert.throws(() => parseBuildInventory(targets, cores(), file), /rev and version must be null without a catalog release/);
  const { release: _release, ...missing } = versions().cores['shinki.emu.musica'];
  assert.throws(
    () => parseBuildInventory(targets, cores(), { ...versions(), cores: { ...versions().cores, 'shinki.emu.musica': missing } }),
    /shinki\.emu\.musica\.release: is missing/,
  );
});

test('a legacy ShinkiEMU release keeps the owner repo and uses the monorepo tag', () => {
  const file = versions();
  file.cores['shinki.emu.musica'].version = '0.1.0-beta.5';
  file.cores['shinki.emu.musica'].release = { repo: 'https://github.com/Project-Shinkirou/ShinkiEMU', tag: 'core-shinki-emu-musica-v0.1.0-beta.5' };
  const [, musica] = parseBuildInventory(targets, cores(), file).cores;
  assert.equal(musica.repo, `${ORG}shinki-emu-musica`);
  assert.equal(musica.revision_repo, 'https://github.com/Project-Shinkirou/ShinkiEMU');
  file.cores['shinki.emu.musica'].release = { repo: 'https://github.com/Project-Shinkirou/ShinkiEMU', tag: '0.1.0-beta.5' };
  assert.throws(() => parseBuildInventory(targets, cores(), file), /release\.tag: must be core-shinki-emu-musica-v0\.1\.0-beta\.5/);
  file.cores['shinki.emu.musica'].release = { repo: `${ORG}shinki-emu-cmvs`, tag: '0.1.0-beta.5' };
  assert.throws(() => parseBuildInventory(targets, cores(), file), /release\.repo: must be/);
});

test('core repositories must be the designated owner repositories', () => {
  const file = versions();
  file.cores['shinki.emu.musica'].repo = 'https://github.com/Project-Shinkirou/ShinkiEMU';
  assert.throws(() => parseBuildInventory(targets, cores(), file), /shinki\.emu\.musica\.repo: must be https:\/\/github\.com\/Project-Shinkirou\/shinki-emu-musica/);
  const fork = versions();
  fork.cores.rfvp.repo = 'https://github.com/xmoezzz/rfvp';
  assert.throws(() => parseBuildInventory(targets, cores(), fork), /organization fork/);
});

test('a third-party core validates its label, pin and missing release', () => {
  const file = versions();
  file.cores.rfvp.version = '0.7.0';
  assert.throws(() => parseBuildInventory(targets, cores(), file), /rfvp\.version: must be 0\.7\.0@111111111111 \(adapter aaaaaaaaaaaa\)/);
  const released = versions();
  released.cores.rfvp.release = { repo: `${ORG}rfvp`, tag: '0.7.0-shinki-4' };
  assert.throws(() => parseBuildInventory(targets, cores(), released), /must be null for a third-party core/);
  const unpinned = versions();
  unpinned.cores.rfvp.rev = null;
  assert.throws(() => parseBuildInventory(targets, cores(), unpinned), /rfvp\.rev/);
  const inventory = cores();
  (inventory.cores[0].attribution as Record<string, unknown>).source = 'x';
  assert.throws(() => parseBuildInventory(targets, inventory, versions()), /unknown field "source"/);
});

test('a blocked target overrides supported_targets, bundled targets and manager_supported', () => {
  const reason = 'Apple builds are excluded from current CI and releases until the cross-build toolchain is validated.';
  const blockedTargets = {
    ...targets,
    targets: targets.targets.map((target) => (target.triple === 'aarch64-apple-ios' ? { ...target, blocked: reason } : target)),
  };
  const inventory = parseBuildInventory(blockedTargets, cores(), versions());
  assert.deepEqual(inventory.targets[1].manager, { target: 'aarch64-apple-ios', status: 'blocked', reason });
  for (const core of inventory.cores) {
    assert.deepEqual(core.targets[1], { target: 'aarch64-apple-ios', status: 'blocked', reason });
  }
});

test('an empty blocked string leaves the target unaffected', () => {
  const emptyBlocked = { ...targets, targets: targets.targets.map((target) => ({ ...target, blocked: '' })) };
  const [rfvp] = parseBuildInventory(emptyBlocked, cores(), versions()).cores;
  assert.equal(rfvp.targets[1].status, 'blocked');
});

test('multi-engine cores expose logical core IDs and reject duplicates', () => {
  const inventory = cores();
  inventory.cores[0].logical_cores = [
    { id: 'rfvp-sub1', family_id: 'sub1', family_name: 'Sub1' },
    { id: 'rfvp-sub2', family_id: 'sub2', family_name: 'Sub2' },
  ];
  const parsed = parseBuildInventory(targets, inventory, versions());
  assert.deepEqual(
    parsed.cores[0].logical_cores.map((entry) => entry.id),
    ['rfvp-sub1', 'rfvp-sub2'],
  );
  const plugins = allCorePluginIds(parsed.cores);
  assert.ok(plugins.has('rfvp'));
  assert.ok(plugins.has('rfvp-sub1'));
  assert.ok(plugins.has('rfvp-sub2'));

  inventory.cores[0].logical_cores = [
    { id: 'rfvp', family_id: 'sub1', family_name: 'Sub1' },
  ];
  assert.throws(() => parseBuildInventory(targets, inventory, versions()), /duplicate core "rfvp"/);
});

const UPSTREAM_COMMIT = '1'.repeat(40);
const ADAPTER_COMMIT = '7c241b477fb10efd981b20af67b1fb9745ec97fe';

function upstreamIdentity(overrides: Partial<CoreIdentity['upstream']> = {}): CoreIdentity['upstream'] {
  return {
    repo: 'https://github.com/xmoezzz/rfvp',
    ref_kind: 'tag',
    ref_name: 'v0.2.0',
    commit: UPSTREAM_COMMIT,
    ...overrides,
  };
}

function adapterIdentity(overrides: Partial<CoreIdentity['adapter']> = {}): CoreIdentity['adapter'] {
  return {
    repo: 'https://github.com/Project-Shinkirou/rfvp',
    branch: 'shinki',
    commit: ADAPTER_COMMIT,
    ...overrides,
  };
}

function coreIdentity(overrides: Partial<CoreIdentity> = {}): CoreIdentity {
  return {
    upstream: upstreamIdentity(overrides.upstream),
    adapter: adapterIdentity(overrides.adapter),
    release_sequence: overrides.release_sequence ?? 2,
  };
}

/** Mirror of the metadata contract, used to build and cross-check test vectors. */
function catalogVersion(identity: CoreIdentity): string {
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
  const digest = createHash('sha256').update(canonical, 'utf8').digest('hex');
  const slug = identity.upstream.ref_name.slice(0, 16).replace(/[^A-Za-z0-9]/g, '-').toLowerCase();
  return `${identity.upstream.ref_kind}-${slug}-${digest}`;
}

function legacyEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    plugin_id: 'rfvp',
    display_name: 'RFVP',
    family_name: 'FVP',
    version: '0.1.0-beta.1',
    abi: 'shinki.emu.native.c.v3',
    platform: 'windows-x86_64',
    url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-v0.1.0-beta.1/shinki-emu-core-rfvp-0.1.0-beta.1-windows-x86_64.zip`,
    sha256: 'f'.repeat(64),
    size: 1024,
    license: 'MPL-2.0',
    release_tag: 'core-rfvp-v0.1.0-beta.1',
    ...overrides,
  };
}

function externalEntry(
  pluginId: string,
  identity: CoreIdentity,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const version = catalogVersion(identity);
  const release_tag = `core-${pluginId.toLowerCase().replace(/[._]/g, '-')}-${version}`;
  const platform = String(overrides.platform ?? 'windows-x86_64');
  return {
    plugin_id: pluginId,
    display_name: 'RFVP',
    family_name: 'FVP',
    version,
    abi: 'shinki.emu.native.c.v3',
    platform,
    url: `${RELEASE_DOWNLOAD_PREFIX}${release_tag}/shinki-emu-core-${pluginId}-${version}-${platform}.zip`,
    sha256: 'a'.repeat(64),
    size: 2048,
    license: 'MPL-2.0',
    release_tag,
    identity,
    ...overrides,
  };
}

function catalogV2(entries: unknown[]): unknown {
  return { schema: CORES_V2_SCHEMA, entries };
}

test('legacy cores.v1 entries stay SemVer and carry no identity', () => {
  const [release] = parseCores({ schema: CORES_SCHEMA, entries: [legacyEntry()] }, new Set(['rfvp']), 'cores.json');
  assert.equal(release.version, '0.1.0-beta.1');
  assert.equal(release.identity, null);
  assert.equal(coreReleaseLabel(release), '0.1.0-beta.1');
});

test('cores-v2 keeps legacy history and validates a tag identity digest', () => {
  const identity = coreIdentity();
  const version = 'tag-v0-2-0-c905156a27f88c96c23ed0e2b4248dc9d6edbaaa8cc2c525a7d6844422e1d3b8';
  assert.equal(catalogVersion(identity), version);
  const releases = parseCores(catalogV2([legacyEntry(), externalEntry('rfvp', identity, { version })]), new Set(['rfvp']), 'cores-v2.json');
  assert.equal(releases.length, 2);
  assert.equal(releases[1].version, version);
  assert.deepEqual(releases[1].identity, identity);
  assert.equal(releases[1].release_tag, `core-rfvp-${version}`);
  assert.equal(coreReleaseLabel(releases[1]), 'v0.2.0@111111111111 (adapter 7c241b477fb1)');
});

test('a slash branch keeps its raw ref and a 16-byte digest slug', () => {
  const identity = coreIdentity({
    upstream: upstreamIdentity({
      repo: 'https://github.com/xmoezzz/siglus_rs',
      ref_kind: 'branch',
      ref_name: 'feature/save-load',
      commit: '2'.repeat(40),
    }),
    adapter: adapterIdentity({
      repo: 'https://github.com/Project-Shinkirou/siglus_rs',
      commit: '2436c25fc966306e03cdada833b507eec97b51c4',
    }),
    release_sequence: 7,
  });
  const version = catalogVersion(identity);
  assert.match(version, /^branch-feature-save-loa-[0-9a-f]{64}$/);
  assert.equal(version.length, 88);
  const [release] = parseCores(catalogV2([externalEntry('siglus_rs', identity)]), new Set(['siglus_rs']), 'cores-v2.json');
  assert.equal(release.identity?.upstream.ref_name, 'feature/save-load');
  assert.equal(release.version, version);
  assert.equal(coreReleaseLabel(release), 'feature/save-load@222222222222 (adapter 2436c25fc966)');
});

test('cores.v1 rejects identity and v2 rejects a null identity', () => {
  const identity = coreIdentity();
  assert.throws(
    () => parseCores({ schema: CORES_SCHEMA, entries: [externalEntry('rfvp', identity)] }, new Set(['rfvp']), 'cores.json'),
    /shinki\.emu\.cores\.v1 entries carry no identity/,
  );
  assert.throws(
    () => parseCores(catalogV2([{ ...legacyEntry(), identity: null }]), new Set(['rfvp']), 'cores-v2.json'),
    /identity: must be omitted, not null/,
  );
});

test('identity version and release tag must match the provenance digest', () => {
  const identity = coreIdentity();
  assert.throws(
    () => parseCores(catalogV2([externalEntry('rfvp', identity, { version: `tag-v0-2-0-${'0'.repeat(64)}` })]), new Set(['rfvp']), 'cores-v2.json'),
    /does not match the provenance digest/,
  );
  assert.throws(
    () => parseCores(catalogV2([externalEntry('rfvp', identity, { release_tag: 'core-other-wrong' })]), new Set(['rfvp']), 'cores-v2.json'),
    /release_tag: must be core-rfvp-/,
  );
});

test('identity fields reject unsupported refs, repos, commits and sequences', () => {
  const invalid = (identity: CoreIdentity) =>
    parseCores(catalogV2([externalEntry('rfvp', identity)]), new Set(['rfvp']), 'cores-v2.json');
  assert.throws(() => invalid(coreIdentity({ upstream: upstreamIdentity({ ref_kind: 'commit' as 'tag' }) })), /ref_kind/);
  assert.throws(() => invalid(coreIdentity({ upstream: upstreamIdentity({ commit: 'A'.repeat(40) }) })), /upstream\.commit/);
  assert.throws(() => invalid(coreIdentity({ upstream: upstreamIdentity({ ref_name: 'feature branch' }) })), /valid Git ref/);
  assert.throws(() => invalid(coreIdentity({ upstream: upstreamIdentity({ repo: 'https://github.com/Project-Shinkirou/rfvp' }) })), /original project/);
  assert.throws(() => invalid(coreIdentity({ adapter: adapterIdentity({ repo: 'https://github.com/other/rfvp' }) })), /organization fork/);
  assert.throws(() => invalid(coreIdentity({ release_sequence: 0 })), /release_sequence/);
});

test('Git refs accept the backend charset and reject unsafe segments', () => {
  const valid = coreIdentity({ upstream: upstreamIdentity({ ref_name: 'A-1_2.3+4/abc' }) });
  const [release] = parseCores(catalogV2([externalEntry('rfvp', valid)]), new Set(['rfvp']), 'cores-v2.json');
  assert.equal(release.identity?.upstream.ref_name, 'A-1_2.3+4/abc');
  const invalidRef = (ref: string) =>
    parseCores(catalogV2([externalEntry('rfvp', coreIdentity({ upstream: upstreamIdentity({ ref_name: ref }) }))]), new Set(['rfvp']), 'cores-v2.json');
  for (const ref of [
    '../evil',
    '.hidden',
    'foo/.hidden',
    'foo.lock',
    'foo/bar.lock',
    'foo//bar',
    '/foo',
    'foo/',
    'foo@bar',
    'foo\\bar',
    'foo.',
    'foo@{bar',
    'foo bar',
  ]) {
    assert.throws(() => invalidRef(ref), /valid Git ref/, ref);
  }
});

test('core repositories reject dot segments, forks and .git suffixes', () => {
  const invalid = (identity: CoreIdentity) =>
    parseCores(catalogV2([externalEntry('rfvp', identity)]), new Set(['rfvp']), 'cores-v2.json');
  for (const repo of ['https://github.com/./rfvp', 'https://github.com/../rfvp', 'https://github.com/xmoezzz/..']) {
    assert.throws(
      () => invalid(coreIdentity({ upstream: upstreamIdentity({ repo }) })),
      /owner and repository/,
      repo,
    );
  }
  assert.throws(
    () => invalid(coreIdentity({ upstream: upstreamIdentity({ repo: 'https://github.com/project-shinkirou/rfvp' }) })),
    /original project/,
  );
  assert.throws(
    () => invalid(coreIdentity({ adapter: adapterIdentity({ repo: 'https://github.com/Project-Shinkirou/rfvp.git' }) })),
    /\.git/,
  );
});

test('legacy core versions stay within 64 characters', () => {
  const version = `0.1.0-${'a'.repeat(60)}`;
  assert.throws(
    () =>
      parseCores(
        {
          schema: CORES_SCHEMA,
          entries: [
            legacyEntry({
              version,
              release_tag: 'core-rfvp-long',
              url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-long/a.zip`,
            }),
          ],
        },
        new Set(['rfvp']),
        'cores.json',
      ),
    /legacy core version exceeds 64 characters/,
  );
});

test('compatibility v4 caps emulator versions at 64 and v5 allows 88', () => {
  const snapshot = (schema: string, emulatorVersion: string, managerVersion = '1.0.0') => ({
    schema,
    generated_at_unix_ms: 0,
    entries: [
      {
        vn_id: 'v1',
        release_id: 'r1',
        emulator: 'rfvp',
        status: 'perfect',
        notes: null,
        emulator_version: emulatorVersion,
        manager_version: managerVersion,
        platform: 'windows',
        architecture: 'x86_64',
        variant: 'desktop',
        issue: null,
        updated_at_unix_ms: 0,
      },
    ],
  });
  const parse = (value: unknown) => parseCompatibility(value, new Set(['rfvp']));
  assert.equal(parse(snapshot(COMPATIBILITY_SCHEMA, 'a'.repeat(64)))[0].emulator_version, 'a'.repeat(64));
  assert.throws(() => parse(snapshot(COMPATIBILITY_SCHEMA, 'a'.repeat(65))), /emulator_version/);
  assert.throws(() => parse(snapshot(COMPATIBILITY_SCHEMA, 'a'.repeat(88))), /emulator_version/);
  assert.equal(parse(snapshot(COMPATIBILITY_V5_SCHEMA, 'a'.repeat(88)))[0].emulator_version, 'a'.repeat(88));
  assert.throws(() => parse(snapshot(COMPATIBILITY_V5_SCHEMA, 'a'.repeat(89))), /emulator_version/);
  assert.throws(
    () => parse(snapshot(COMPATIBILITY_V5_SCHEMA, 'a'.repeat(64), 'b'.repeat(65))),
    /manager_version/,
  );
});

test('compatibility records key by (vn_id, release_id) pair for bundled releases', () => {
  const entry = (vn_id: string) => ({
    vn_id,
    release_id: 'r126102',
    emulator: 'cmvs-rs',
    status: 'completable',
    notes: null,
    emulator_version: '0.1.0',
    manager_version: '0.1.0-beta.12',
    platform: 'windows',
    architecture: 'x86_64',
    variant: 'desktop',
    issue: null,
    updated_at_unix_ms: 1,
  });
  const parsed = parseCompatibility(
    {
      schema: COMPATIBILITY_V5_SCHEMA,
      generated_at_unix_ms: 0,
      entries: [entry('v10957'), entry('v13108')],
    },
    new Set(['cmvs-rs']),
  );
  assert.equal(parsed.length, 2);
  assert.throws(
    () =>
      parseCompatibility(
        {
          schema: COMPATIBILITY_V5_SCHEMA,
          generated_at_unix_ms: 0,
          entries: [entry('v10957'), entry('v10957')],
        },
        new Set(['cmvs-rs']),
      ),
    /duplicate record key v10957\/r126102\/cmvs-rs\/windows\/x86_64\/desktop/,
  );
});

test('external core slugs stay inside the 32-byte release tag budget', () => {
  const pluginId = 'a'.repeat(33);
  assert.throws(
    () => parseCores(catalogV2([externalEntry(pluginId, coreIdentity())]), new Set([pluginId]), 'cores-v2.json'),
    /external core slug exceeds 32 characters/,
  );
});

test('one release_sequence may span platforms but not versions', () => {
  const identity = coreIdentity();
  const releases = parseCores(
    catalogV2([
      externalEntry('rfvp', identity, { platform: 'windows-x86_64' }),
      externalEntry('rfvp', identity, { platform: 'linux-x86_64' }),
    ]),
    new Set(['rfvp']),
    'cores-v2.json',
  );
  assert.equal(releases.length, 2);
  assert.equal(new Set(releases.map((release) => release.version)).size, 1);
  const another = coreIdentity({
    upstream: upstreamIdentity({ ref_name: 'v0.3.0', commit: '3'.repeat(40) }),
  });
  assert.throws(
    () => parseCores(catalogV2([externalEntry('rfvp', identity), externalEntry('rfvp', another)]), new Set(['rfvp']), 'cores-v2.json'),
    /is reused with a different version/,
  );
});

test('release order uses release_sequence and SemVer, never branch text', () => {
  const sequence2 = coreIdentity({
    upstream: upstreamIdentity({ ref_name: 'release/9', commit: '4'.repeat(40) }),
    release_sequence: 2,
  });
  const sequence10 = coreIdentity({
    upstream: upstreamIdentity({ ref_name: 'release/10', commit: '5'.repeat(40) }),
    release_sequence: 10,
  });
  const releases = parseCores(
    catalogV2([
      legacyEntry({ version: '0.1.0-beta.9', platform: 'windows-x86_64', release_tag: 'core-rfvp-v0.1.0-beta.9', url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-v0.1.0-beta.9/a.zip` }),
      legacyEntry({ version: '0.1.0-beta.10', platform: 'linux-x86_64', release_tag: 'core-rfvp-v0.1.0-beta.10', url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-v0.1.0-beta.10/b.zip` }),
      legacyEntry({ version: '9.9.9', platform: 'macos-aarch64', release_tag: 'core-rfvp-v9.9.9', url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-v9.9.9/c.zip` }),
      externalEntry('rfvp', sequence2, { platform: 'windows-x86_64' }),
      externalEntry('rfvp', sequence10, { platform: 'windows-x86_64' }),
    ]),
    new Set(['rfvp']),
    'cores-v2.json',
  );
  const sorted = sortCoreReleases(releases);
  assert.deepEqual(
    sorted.map((release) => release.identity?.release_sequence ?? release.version),
    [10, 2, '9.9.9', '0.1.0-beta.10', '0.1.0-beta.9'],
  );
  assert.equal(latestCoreRelease(releases)?.identity?.release_sequence, 10);
});

test('legacy-only cores pick the highest SemVer, including prerelease numbers', () => {
  const releases = parseCores(
    catalogV2([
      legacyEntry({ version: '0.1.0-beta.9', platform: 'windows-x86_64', release_tag: 'core-rfvp-v0.1.0-beta.9', url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-v0.1.0-beta.9/a.zip` }),
      legacyEntry({ version: '0.1.0-beta.10', platform: 'linux-x86_64', release_tag: 'core-rfvp-v0.1.0-beta.10', url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-v0.1.0-beta.10/b.zip` }),
      legacyEntry({ version: '0.1.0', platform: 'macos-aarch64', release_tag: 'core-rfvp-v0.1.0', url: `${RELEASE_DOWNLOAD_PREFIX}core-rfvp-v0.1.0/c.zip` }),
    ]),
    new Set(['rfvp']),
    'cores-v2.json',
  );
  assert.equal(latestCoreRelease(releases)?.version, '0.1.0');
  assert.deepEqual(sortCoreReleases(releases).map((release) => release.version), ['0.1.0', '0.1.0-beta.10', '0.1.0-beta.9']);
});

function ownerEntry(pluginId: string, repo: string, version: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    plugin_id: pluginId,
    display_name: 'Owned',
    family_name: 'Owned',
    version,
    abi: 'shinki.emu.native.c.v3',
    platform: 'windows-x86_64',
    url: `${ORG}${repo}/releases/download/${version}/core-${version}-windows-x86_64.zip`,
    sha256: 'c'.repeat(64),
    size: 4096,
    license: 'MIT OR Apache-2.0',
    release_tag: version,
    ...overrides,
  };
}

const catalogV3 = (entries: unknown[]) => ({ schema: CORES_V3_SCHEMA, entries });

test('cores-v3 accepts the designated owner repository next to the published monorepo entries', () => {
  const known = new Set(['rfvp', 'shinki.emu.lucifen', 'krkr2']);
  const identity = coreIdentity({ adapter: adapterIdentity({ repo: `${ORG}rfvp` }), release_sequence: 4 });
  const owned = externalEntry('rfvp', identity, {
    release_tag: '0.7.0-shinki-4',
    url: `${ORG}rfvp/releases/download/0.7.0-shinki-4/shinki-emu-core-rfvp-${catalogVersion(identity)}-windows-x86_64.zip`,
  });
  const releases = parseCores(
    catalogV3([legacyEntry(), ownerEntry('shinki.emu.lucifen', 'shinki-emu-lucifen', '0.1.0-beta.2'), owned]),
    known,
    'cores-v3.json',
  );
  assert.deepEqual(releases.map((release) => release.repo), [
    'https://github.com/Project-Shinkirou/ShinkiEMU',
    `${ORG}shinki-emu-lucifen`,
    `${ORG}rfvp`,
  ]);
  assert.equal(latestCoreRelease(releases.filter((release) => release.plugin_id === 'rfvp'))?.release_tag, '0.7.0-shinki-4');
  for (const name of ['cores.json', 'cores-v2.json'] as const) {
    assert.throws(
      () => parseCores({ schema: name === 'cores.json' ? CORES_SCHEMA : CORES_V2_SCHEMA, entries: [ownerEntry('shinki.emu.lucifen', 'shinki-emu-lucifen', '0.1.0-beta.2')] }, known, name),
      /url: must be https:\/\/github\.com\/Project-Shinkirou\/ShinkiEMU\/releases\/download\/0\.1\.0-beta\.2\/<asset>$/,
    );
  }
  assert.throws(() => parseCores(catalogV3([]), known, 'cores-v2.json'), /schema: expected shinki\.emu\.cores\.v2/);
});

test('cores-v3 binds each owner URL to the exact designated repository', () => {
  const known = new Set(['rfvp', 'shinki.emu.lucifen', 'unknown-core']);
  const parse = (entry: unknown) => parseCores(catalogV3([entry]), known, 'cores-v3.json');
  const base = `${ORG}shinki-emu-lucifen/releases/download`;
  for (const url of [
    `${ORG}shinki-emu-cmvs/releases/download/0.1.0/a.zip`,
    `${ORG}Shinki-Emu-Lucifen/releases/download/0.1.0/a.zip`,
    `https://github.com/another-org/shinki-emu-lucifen/releases/download/0.1.0/a.zip`,
    `${base}/0.1.0/../a.zip`,
    `${base}/0.1.0/%2e%2e`,
    `${base}/0.1.0/..`,
    `${base}/0.1.0/nested/a.zip`,
    `${base}/0.1.0/`,
    `${base}/0.1.0/a.zip?x=1`,
    `${base}/0.1.0/a.zip#x`,
    `${base}/0.1.1/a.zip`,
    `${base}/0.1.0/${'a'.repeat(257)}`,
  ]) {
    assert.throws(() => parse(ownerEntry('shinki.emu.lucifen', 'shinki-emu-lucifen', '0.1.0', { url })), /\.url: must be/, url);
  }
  assert.throws(() => parse(ownerEntry('unknown-core', 'unknown-core', '0.1.0')), /\.url: must be/);
  const identity = coreIdentity({ adapter: adapterIdentity({ repo: `${ORG}siglus_rs` }) });
  assert.throws(
    () => parse(externalEntry('rfvp', identity, { release_tag: 'r1', url: `${ORG}rfvp/releases/download/r1/a.zip` })),
    /\.url: must be/,
  );
  assert.equal(parse(ownerEntry('shinki.emu.lucifen', 'shinki-emu-lucifen', '0.1.0+build.1'))[0].release_tag, '0.1.0+build.1');
});

test('first-party core versions must be the newest catalog release at the recorded repository and tag', () => {
  const [, musica] = parseBuildInventory(targets, cores(), versions()).cores;
  const known = new Set(['shinki.emu.musica']);
  const releases = (...entries: unknown[]) => parseCores(catalogV3(entries), known, 'cores-v3.json');
  const legacy = (version: string) =>
    legacyEntry({
      plugin_id: 'shinki.emu.musica',
      version,
      release_tag: `core-shinki-emu-musica-v${version}`,
      url: `${RELEASE_DOWNLOAD_PREFIX}core-shinki-emu-musica-v${version}/a.zip`,
    });
  checkCoreCatalogVersions([musica], releases(legacy('0.1.0-beta.5'), ownerEntry('shinki.emu.musica', 'shinki-emu-musica', '0.1.0-beta.6')));
  assert.throws(
    () => checkCoreCatalogVersions([musica], releases(legacy('0.1.0-beta.5'))),
    /shinki-emu-musica 0\.1\.0-beta\.6 \(0\.1\.0-beta\.6\) is not in the core catalog/,
  );
  assert.throws(
    () =>
      checkCoreCatalogVersions(
        [musica],
        releases(ownerEntry('shinki.emu.musica', 'shinki-emu-musica', '0.1.0-beta.6'), ownerEntry('shinki.emu.musica', 'shinki-emu-musica', '0.1.0-beta.7')),
      ),
    /is not the newest catalog release/,
  );
});

test('the synthetic snapshot keeps every legacy entry, lists owner releases in v3 and matches core-versions.json', () => {
  const raw = (name: string) => readFileSync(new URL(`../fixtures/synthetic/data/${name}`, import.meta.url), 'utf8');
  const data = (name: string) => JSON.parse(raw(name));
  const inventory = parseBuildInventory(parseToml(raw('build-targets.toml')), parseToml(raw('build-cores.toml')), data('core-versions.json'));
  const known = new Set(inventory.cores.map((core) => core.plugin_id));
  const legacy = parseCores(data('cores.json'), known, 'cores.json');
  const v2 = parseCores(data('cores-v2.json'), known, 'cores-v2.json');
  const v3 = parseCores(data('cores-v3.json'), known, 'cores-v3.json');
  assert.equal(v2.length, legacy.length + 2);
  for (let i = 0; i < legacy.length; i += 1) {
    const { identity: catalogIdentity, ...fields } = v2[i];
    const { identity: legacyIdentity, ...legacyFields } = legacy[i];
    assert.equal(catalogIdentity, null);
    assert.equal(legacyIdentity, null);
    assert.deepEqual(fields, legacyFields);
  }
  assert.deepEqual(v3.slice(0, v2.length), v2);
  assert.ok(v3.slice(v2.length).every((release) => release.repo !== 'https://github.com/Project-Shinkirou/ShinkiEMU'));
  checkCoreCatalogVersions(inventory.cores, v3);
  const rfvp = sortCoreReleases(v3.filter((release) => release.plugin_id === 'rfvp'));
  assert.equal(rfvp[0].repo, `${ORG}rfvp`);
  assert.equal(rfvp[0].identity?.release_sequence, 3);
  assert.equal(rfvp[2].version, '0.1.0-beta.1');
  const siglus = v3.find((release) => release.plugin_id === 'siglus_rs');
  assert.equal(coreReleaseLabel(siglus!), 'feature/save-load@222222222222 (adapter 2436c25fc966)');
  const byId = Object.fromEntries(inventory.cores.map((core) => [core.plugin_id, core]));
  assert.equal(byId['shinki.emu.adv32'].version, null);
  assert.equal(byId['whitealbum2-Android'].repo, `${ORG}whitealbum2-Android`);
  assert.ok(!inventory.targets.some((target) => target.variant === 'simulator' && target.platform === 'ohos'));
});

const v2Release = (id: string, vn: string, edition = 'DL') => ({
  release_id: id,
  vn_id: vn,
  title: { 'zh-CN': `${id} 版`, en: `${id} edition` },
  edition,
  game_version: null,
  fingerprints: [{ path: 'game.exe', size: 10, sha256: 'a'.repeat(64) }],
});
const v2Entry = (id: string, releases: unknown[]) => ({
  id,
  title: { 'zh-CN': id, en: id },
  version: '0.1.0',
  emulators: ['renpy'],
  source_url: null,
  license: 'MIT',
  authorization_url: null,
  summary: { 'zh-CN': id, en: id },
  issue_url: null,
  recipe: { script: `${id}.luau` },
  releases,
});

test('patches.v2 binds recipes to releases and derives works from them', () => {
  const [patch] = parsePatchesV2(
    { schema: PATCHES_V2_SCHEMA, entries: [v2Entry('p', [v2Release('r2', 'v1'), v2Release('r3', 'v1'), v2Release('r4', 'v9')])] },
    new Set(['renpy']),
  );
  assert.deepEqual(patch.vn_ids, ['v1', 'v9']);
  assert.deepEqual(patch.releases.map((release) => release.release_id), ['r2', 'r3', 'r4']);
  assert.equal(patch.releases[0].game_version, null);
});

test('patches.v2 rejects kind, empty bindings, unsafe paths and conflicting release descriptions', () => {
  const cores = new Set(['renpy']);
  const parse = (entries: unknown[]) => parsePatchesV2({ schema: PATCHES_V2_SCHEMA, entries }, cores);
  assert.throws(() => parse([{ ...v2Entry('p', [v2Release('r2', 'v1')]), kind: 'recipe' }]), /unknown field "kind"/);
  assert.throws(() => parse([v2Entry('p', [])]), /needs at least one release/);
  assert.throws(() => parse([v2Entry('p', [{ ...v2Release('r2', 'v1'), fingerprints: [] }])]), /needs at least one file/);
  assert.throws(
    () => parse([v2Entry('p', [{ ...v2Release('r2', 'v1'), fingerprints: [{ path: '../x', size: 1, sha256: 'a'.repeat(64) }] }])]),
    /safe relative path/,
  );
  assert.throws(() => parse([v2Entry('p', [v2Release('r2', 'v1'), v2Release('r2', 'v1')])]), /repeats a release_id/);
  assert.throws(
    () => parse([v2Entry('p', [v2Release('r2', 'v1')]), v2Entry('q', [v2Release('r2', 'v1', 'Steam')])]),
    /describes r2 differently/,
  );
  assert.equal(parse([v2Entry('p', [v2Release('r2', 'v1')]), v2Entry('q', [v2Release('r2', 'v1')])]).length, 2);
});

test('fingerprint paths accept the player\'s Unicode file names and reject unsafe forms', () => {
  const cores = new Set(['renpy']);
  const withPath = (path: string) =>
    parsePatchesV2(
      {
        schema: PATCHES_V2_SCHEMA,
        entries: [v2Entry('p', [{ ...v2Release('r2', 'v1'), fingerprints: [{ path, size: 1, sha256: 'a'.repeat(64) }] }])],
      },
      cores,
    )[0].releases[0].fingerprints[0].path;
  for (const path of ['夏空的英仙座.exe', 'game/code.rpa', 'データ/セーブ 01.dat', `${'あ'.repeat(341)}`]) {
    assert.equal(withPath(path), path);
  }
  for (const path of [
    '/abs.exe', 'C:/game.exe', 'game\\code.rpa', 'game.exe:stream', 'a/../b', './a', 'a//b', 'game.', 'game ',
    'a\u0000b', `${'あ'.repeat(342)}`,
  ]) {
    assert.throws(() => withPath(path), /safe relative path|length must be|control characters/, path);
  }
});

test('patches.v2 downloads default to none and must be HTTPS with digest and size up to 1 GiB', () => {
  const cores = new Set(['renpy']);
  const withDownloads = (downloads: unknown) =>
    parsePatchesV2(
      { schema: PATCHES_V2_SCHEMA, entries: [{ ...v2Entry('p', [v2Release('r2', 'v1')]), downloads }] },
      cores,
    )[0].downloads;
  const file = { url: 'https://example.org/a.bin', sha256: 'b'.repeat(64), size: 10 };
  assert.deepEqual(
    parsePatchesV2({ schema: PATCHES_V2_SCHEMA, entries: [v2Entry('p', [v2Release('r2', 'v1')])] }, cores)[0].downloads,
    [],
  );
  assert.deepEqual(withDownloads([]), []);
  assert.deepEqual(withDownloads([file]), [file]);
  assert.equal(withDownloads([{ ...file, size: 1024 * 1024 * 1024 }])[0].size, 1024 * 1024 * 1024);
  assert.throws(() => withDownloads([{ ...file, url: 'http://example.org/a.bin' }]), /https URL/);
  assert.throws(() => withDownloads([{ ...file, url: 'https://u:p@example.org/a.bin' }]), /without credentials/);
  assert.throws(() => withDownloads([{ ...file, sha256: 'B'.repeat(64) }]), /must match/);
  assert.throws(() => withDownloads([{ ...file, size: 0 }]), /integer in 1\.\./);
  assert.throws(() => withDownloads([{ ...file, size: 1024 * 1024 * 1024 + 1 }]), /integer in 1\.\./);
  assert.throws(() => withDownloads([{ ...file, kind: 'hosted' }]), /unknown field "kind"/);
  assert.throws(() => withDownloads([file, { ...file, size: 11 }]), /repeats a url/);
  assert.throws(() => withDownloads({}), /expected an array/);
});

test('the synthetic v2 patches keep every legacy id and v1 entries list without releases', () => {
  const data = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/synthetic/data/${name}`, import.meta.url), 'utf8'));
  const known = new Set(Object.keys(data('core-versions.json').cores));
  const legacy = parsePatches(data('patches.json'), known);
  const v2 = parsePatchesV2(data('patches-v2.json'), known);
  assert.ok(v2.every((patch) => patch.releases.length > 0 && patch.recipe !== null));
  const view = legacyPatchView(legacy[0]);
  assert.deepEqual(view.releases, []);
  assert.deepEqual(view.vn_ids, legacy[0].vn_ids);
  assert.equal('kind' in view, false);
});

test('Japanese text falls back to English, then Chinese', () => {
  const all = { 'zh-CN': '中文', en: 'English', ja: '日本語' };
  const noJa = { 'zh-CN': '中文', en: 'English' };
  assert.deepEqual(localizedText(all, 'ja'), { text: '日本語', lang: 'ja' });
  assert.deepEqual(localizedText(noJa, 'ja'), { text: 'English', lang: 'en' });
  assert.deepEqual(localizedText(all, 'en'), { text: 'English', lang: 'en' });
  assert.deepEqual(localizedText(all, 'zh-cn'), { text: '中文', lang: 'zh-CN' });
});

test('a universal Android APK is downloadable while its sources ZIP is excluded', () => {
  const version = '0.1.0-beta.4';
  const tag = `manager-v${version}`;
  const names = [`shinki-emu-manager-manager-${version}-android-universal.apk`, `shinki-emu-manager-${version}-android-aarch64-sources.zip`];
  const release = parseManagerRelease({
    schema: 'shinki.portal.manager_release.v1',
    release: {
      tag, version, prerelease: true, published_at: '2026-10-30T00:00:00Z',
      html_url: `https://github.com/Project-Shinkirou/ShinkiEMU/releases/tag/${tag}`,
      assets: names.map(name => ({ name, url: `https://github.com/Project-Shinkirou/ShinkiEMU/releases/download/${tag}/${name}`, size: 1, sha256: null })),
    },
  }, tag);
  assert.equal(release?.assets.length, 1);
  assert.equal(release?.assets[0].architecture, 'universal');
  assert.equal(release?.assets[0].url.endsWith('.apk'), true);
});

test('an OHOS test-signed HAP is classified as a device test package while preserving APK/desktop entries and rejecting malformed HAPs', () => {
  const version = '0.1.0-beta.5';
  const tag = `manager-v${version}`;
  const names = [
    `shinki-emu-manager-manager-${version}-windows-x86_64.zip`,
    `shinki-emu-manager-manager-${version}-linux-x86_64.zip`,
    `shinki-emu-manager-manager-${version}-macos-aarch64.zip`,
    `shinki-emu-manager-manager-${version}-android-universal.apk`,
    `shinki-emu-manager-manager-${version}-ios-aarch64-device-test.zip`,
    `shinki-emu-manager-manager-${version}-ohos-aarch64-debug-test-signed.hap`,
    `shinki-emu-manager-${version}-ohos-aarch64-debug-test-signed-sources.zip`,
    `shinki-emu-manager-${version}-android-aarch64-sources.zip`,
    `shinki-emu-manager-manager-${version}-ohos-aarch64.hap`,
    `shinki-emu-manager-manager-${version}-ohos-x86_64-debug-test-signed.hap`,
    `shinki-emu-manager-manager-${version}-ohos-aarch64.zip`,
    `shinki-emu-manager-${version}-ohos-aarch64-debug-test-signed.hap`,
    'unrelated-package.hap',
  ];
  const release = parseManagerRelease(
    {
      schema: 'shinki.portal.manager_release.v1',
      release: {
        tag,
        version,
        prerelease: true,
        published_at: '2026-10-31T00:00:00Z',
        html_url: `https://github.com/Project-Shinkirou/ShinkiEMU/releases/tag/${tag}`,
        assets: names.map((name) => ({
          name,
          url: `https://github.com/Project-Shinkirou/ShinkiEMU/releases/download/${tag}/${name}`,
          size: 1,
          sha256: null,
        })),
      },
    },
    tag,
  );
  assert.deepEqual(
    release?.assets.map(({ name, platform, architecture, variant }) => ({ name, platform, architecture, variant })),
    [
      {
        name: `shinki-emu-manager-manager-${version}-windows-x86_64.zip`,
        platform: 'windows',
        architecture: 'x86_64',
        variant: null,
      },
      {
        name: `shinki-emu-manager-manager-${version}-linux-x86_64.zip`,
        platform: 'linux',
        architecture: 'x86_64',
        variant: null,
      },
      {
        name: `shinki-emu-manager-manager-${version}-macos-aarch64.zip`,
        platform: 'macos',
        architecture: 'aarch64',
        variant: null,
      },
      {
        name: `shinki-emu-manager-manager-${version}-android-universal.apk`,
        platform: 'android',
        architecture: 'universal',
        variant: null,
      },
      {
        name: `shinki-emu-manager-manager-${version}-ios-aarch64-device-test.zip`,
        platform: 'ios',
        architecture: 'aarch64',
        variant: 'device',
      },
      {
        name: `shinki-emu-manager-manager-${version}-ohos-aarch64-debug-test-signed.hap`,
        platform: 'ohos',
        architecture: 'aarch64',
        variant: 'device',
      },
    ],
  );

  const downloads = managerDownloads(
    [
      {
        triple: 'aarch64-unknown-linux-ohos',
        platform: 'ohos',
        architecture: 'aarch64',
        variant: 'device',
        manager: { target: 'aarch64-unknown-linux-ohos', status: 'supported', reason: null },
      },
    ],
    release,
  );
  const ohos = downloads.find((card) => card.platform === 'ohos');
  assert.equal(ohos?.state, 'test');
  assert.equal(ohos?.direct, null);
  assert.equal(ohos?.assets.length, 1);

});

function managerReleaseFile(tag: string, version: string, names: string[]): unknown {
  return {
    schema: 'shinki.portal.manager_release.v1',
    release: {
      tag,
      version,
      prerelease: true,
      published_at: '2026-12-01T01:07:05Z',
      html_url: `https://github.com/Project-Shinkirou/ShinkiEMU/releases/tag/${tag}`,
      assets: names.map((name) => ({ name, url: `${RELEASE_DOWNLOAD_PREFIX}${tag}/${name}`, size: 1, sha256: null })),
    },
  };
}

const kinds = (release: ManagerRelease | null) =>
  release?.assets.map(({ name, platform, architecture, variant }) => ({ name, platform, architecture, variant }));

test('a Linux AppImage is offered as a direct Manager download', () => {
  const tag = '0.4.3';
  const name = `ShinkiEMU-Manager-${tag}-linux-x86_64.AppImage`;
  const release = parseManagerRelease(managerReleaseFile(tag, tag, [name]), tag);
  const card = managerDownloads([], release).find(({ platform }) => platform === 'linux');
  assert.equal(card?.state, 'download');
  assert.equal(card?.direct?.name, name);
});

test('a bare SemVer Manager release lists its six ShinkiEMU-Manager packages and no simulator build', () => {
  const version = '0.1.0-beta.12';
  const binary = (suffix: string) => `ShinkiEMU-Manager-${version}-${suffix}`;
  const release = parseManagerRelease(
    managerReleaseFile(version, version, [
      binary('android-universal.apk'),
      binary('ios-aarch64-device-sideload.ipa'),
      binary('linux-x86_64.zip'),
      binary('macos-universal.dmg'),
      binary('ohos-aarch64-debug-test-signed.hap'),
      binary('windows-x86_64.zip'),
      binary('ios-aarch64-simulator-test.zip'),
      binary('macos-aarch64.zip'),
      `shinki-emu-manager-manager-${version}-windows-x86_64.zip`,
      'redistribution-manager-source-inputs.zip',
    ]),
    version,
  );
  assert.equal(release?.tag, version);
  assert.deepEqual(kinds(release), [
    { name: binary('android-universal.apk'), platform: 'android', architecture: 'universal', variant: null },
    { name: binary('ios-aarch64-device-sideload.ipa'), platform: 'ios', architecture: 'aarch64', variant: 'device' },
    { name: binary('linux-x86_64.zip'), platform: 'linux', architecture: 'x86_64', variant: null },
    { name: binary('macos-universal.dmg'), platform: 'macos', architecture: 'universal', variant: null },
    { name: binary('ohos-aarch64-debug-test-signed.hap'), platform: 'ohos', architecture: 'aarch64', variant: 'device' },
    { name: binary('windows-x86_64.zip'), platform: 'windows', architecture: 'x86_64', variant: null },
  ]);
  const macos = managerDownloads(
    [
      {
        triple: 'aarch64-apple-darwin',
        platform: 'macos',
        architecture: 'aarch64',
        variant: 'desktop',
        manager: { target: 'aarch64-apple-darwin', status: 'supported', reason: null },
      },
    ],
    release,
  ).find((card) => card.platform === 'macos');
  assert.equal(macos?.state, 'download');
  assert.equal(macos?.direct?.name, binary('macos-universal.dmg'));
});

test('Manager tags are the bare version or the legacy manager-v form, each with its own binary names', () => {
  const version = '0.1.0-beta.12';
  assert.throws(
    () => parseManagerRelease(managerReleaseFile(version, version, [`shinki-emu-manager-manager-${version}-windows-x86_64.zip`]), version),
    /no ShinkiEMU-Manager-0\.1\.0-beta\.12- package/,
  );
  assert.throws(
    () => parseManagerRelease(managerReleaseFile(version, '0.1.0-beta.11', [`ShinkiEMU-Manager-${version}-windows-x86_64.zip`]), version),
    /does not match tag/,
  );
  assert.throws(() => parseManagerRelease(managerReleaseFile('v0.1.0', '0.1.0', []), 'v0.1.0'), /tag: must match/);
  const legacyTag = 'manager-v0.1.0-beta.10';
  const legacy = (suffix: string) => `shinki-emu-manager-manager-0.1.0-beta.10-${suffix}`;
  const release = parseManagerRelease(
    managerReleaseFile(legacyTag, '0.1.0-beta.10', [
      legacy('android-universal.apk'),
      legacy('ios-aarch64-device-sideload.ipa'),
      legacy('ios-aarch64-simulator-test.zip'),
      legacy('ios-x86_64-simulator-test.zip'),
      legacy('linux-x86_64.zip'),
      legacy('macos-aarch64.zip'),
      legacy('macos-x86_64.zip'),
      legacy('ohos-aarch64-debug-test-signed.hap'),
      legacy('windows-x86_64.zip'),
      `ShinkiEMU-Manager-0.1.0-beta.10-macos-universal.dmg`,
      'redistribution.zip',
    ]),
    legacyTag,
  );
  assert.deepEqual(
    release?.assets.map((asset) => [asset.platform, asset.architecture, asset.variant]),
    [
      ['android', 'universal', null],
      ['ios', 'aarch64', 'device'],
      ['linux', 'x86_64', null],
      ['macos', 'aarch64', null],
      ['macos', 'x86_64', null],
      ['ohos', 'aarch64', 'device'],
      ['windows', 'x86_64', null],
    ],
  );
});

test('the synthetic Manager release uses the bare tag recorded in site-sources.json', () => {
  const data = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/synthetic/data/${name}`, import.meta.url), 'utf8'));
  const tag = data('site-sources.json').manager_release_tag;
  const parsed = parseManagerRelease(data('manager-release.json'), tag);
  assert.deepEqual(
    parsed?.assets.map(({ platform, architecture, variant }) => ({ platform, architecture, variant })),
    [
      { platform: 'windows', architecture: 'x86_64', variant: null },
      { platform: 'linux', architecture: 'x86_64', variant: null },
      { platform: 'macos', architecture: 'universal', variant: null },
      { platform: 'android', architecture: 'universal', variant: null },
      { platform: 'ios', architecture: 'aarch64', variant: 'device' },
      { platform: 'ohos', architecture: 'aarch64', variant: 'device' },
    ],
  );
});

const coverage = (
  families: unknown[],
  engine_releases = 1000,
  total_vns = 50000,
  engine_vns = 30000,
  supported_engine_vns = 15000,
) => ({
  schema: VNDB_COVERAGE_SCHEMA,
  fetched_at: '2026-10-30T00:00:00Z',
  total_vns,
  engine_vns,
  supported_engine_vns,
  engine_releases,
  families,
});
const family = (name: string, engine: string, releases: number) => ({ family: name, engines: [engine], releases });

test('VNDB coverage sums the family counts against releases with an engine', () => {
  const parsed = parseVndbCoverage(coverage([family('CMVS', 'CMVS', 70), family('Ren’Py', "Ren'Py", 300)]), ['CMVS', 'Ren’Py']);
  assert.equal(parsed.total, 370);
  assert.equal(parsed.total_vns, 50000);
  assert.equal(parsed.engine_vns, 30000);
  assert.equal(parsed.supported_engine_vns, 15000);
  assert.equal(parsed.engine_releases, 1000);
  assert.deepEqual(parsed.families.map((entry) => entry.family), ['CMVS', 'Ren’Py']);
});

test('VNDB coverage must list exactly the inventory families', () => {
  assert.throws(() => parseVndbCoverage(coverage([family('CMVS', 'CMVS', 70)]), ['CMVS', 'FVP']), /no counts for FVP/);
  assert.throws(
    () => parseVndbCoverage(coverage([family('CMVS', 'CMVS', 70), family('FVP', 'FVP', 60)]), ['CMVS']),
    /not in build-cores\.toml: FVP/,
  );
});

test('only Leaf, which VNDB does not label with an engine, may go uncounted', () => {
  const parsed = parseVndbCoverage(coverage([family('CMVS', 'CMVS', 70)]), ['CMVS', 'Leaf']);
  assert.deepEqual(parsed.families.map((entry) => entry.family), ['CMVS']);
  assert.throws(() => parseVndbCoverage(coverage([]), ['CMVS', 'Leaf']), /no counts for CMVS$/);
  assert.throws(() => parseVndbCoverage(coverage([family('Leaf', 'AQUAPLUS Engine', 0)]), ['Leaf']), /releases: must be an integer/);
});

test('VNDB coverage rejects zero counts, shared engine strings, inflated totals and unknown fields', () => {
  assert.throws(() => parseVndbCoverage(coverage([family('CMVS', 'CMVS', 0)]), ['CMVS']), /releases: must be an integer/);
  assert.throws(
    () => parseVndbCoverage(coverage([family('A', 'X', 1), family('B', 'X', 1)]), ['A', 'B']),
    /"X" is mapped to two families/,
  );
  assert.throws(() => parseVndbCoverage(coverage([family('CMVS', 'CMVS', 70)], 10), ['CMVS']), /exceed releases with an engine/);
  assert.throws(
    () => parseVndbCoverage(coverage([family('CMVS', 'CMVS', 70)], 1000, 10000, 12000, 5000), ['CMVS']),
    /exceed total VNDB works/,
  );
  assert.throws(
    () => parseVndbCoverage(coverage([family('CMVS', 'CMVS', 70)], 1000, 50000, 10000, 12000), ['CMVS']),
    /exceed works with an engine/,
  );
  assert.throws(() => parseVndbCoverage({ ...coverage([]), share: 0.5 }, []), /unknown field "share"/);
  assert.throws(() => parseVndbCoverage({ ...coverage([]), schema: 'v0' }, []), /schema: must be/);
});

test('VNDB titles accept validated t.vndb.org cover thumbnails and reject external hosts', () => {
  const base = (cover: unknown) => ({
    schema: VNDB_TITLES_SCHEMA,
    vn: {
      v14018: {
        title: 'CHAOS;CHILD',
        alttitle: null,
        ...(cover !== undefined ? { cover } : {}),
      },
    },
    release: {
      r61617: { title: 'CHAOS;CHILD', alttitle: null },
    },
  });
  const parsed = parseVndbTitles(
    base({ url: 'https://t.vndb.org/cv.t/35/75835.jpg', width: 256, height: 384, sensitive: true }),
    new Set(['v14018']),
    new Set(['r61617']),
  );
  assert.deepEqual(parsed.vn.v14018.cover, {
    url: 'https://t.vndb.org/cv.t/35/75835.jpg',
    width: 256,
    height: 384,
    sensitive: true,
  });
  assert.equal(parseVndbTitles(base(undefined), new Set(['v14018']), new Set(['r61617'])).vn.v14018.cover, null);
  assert.throws(
    () =>
      parseVndbTitles(
        base({ url: 'https://example.org/cover.jpg', width: 256, height: 384 }),
        new Set(['v14018']),
        new Set(['r61617']),
      ),
    /t\.vndb\.org/,
  );
});

function runtimeEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    plugin_id: 'demo.fvp',
    version: '1.2.3',
    abi: CORE_ABI_V3,
    platform: 'windows-x86_64',
    url: `${ORG}demo-fvp/releases/download/1.2.3/demo-fvp-1.2.3-windows-x86_64.zip`,
    size: 2048,
    sha256: 'c'.repeat(64),
    license: 'MIT',
    release_tag: '1.2.3',
    repo: `${ORG}demo-fvp`,
    runtime: {
      display_name: 'Demo FVP',
      target: 'x86_64-pc-windows-msvc',
      android_context: 'optional',
      implementations: [{ plugin_id: 'demo.fvp', family_id: 'fvp' }],
    },
    ...overrides,
  };
}

test('core_repository.v2 accepts empty feeds, new package IDs and typed identities', () => {
  assert.deepEqual(parseCoreRepositoryV2({ schema: CORE_REPOSITORY_V2_SCHEMA, entries: [] }), []);

  const identity = coreIdentity({
    adapter: adapterIdentity({ repo: `${ORG}rfvp` }),
    release_sequence: 5,
  });
  const version = catalogVersion(identity);
  const entries = parseCoreRepositoryV2({
    schema: CORE_REPOSITORY_V2_SCHEMA,
    entries: [
      runtimeEntry(),
      runtimeEntry({
        plugin_id: 'rfvp',
        version,
        platform: 'android-aarch64',
        repo: `${ORG}rfvp`,
        release_tag: 'r5',
        url: `${ORG}rfvp/releases/download/r5/rfvp-r5-android-aarch64.zip`,
        identity,
        runtime: {
          display_name: 'RFVP',
          target: 'aarch64-linux-android',
          android_context: 'required',
          implementations: [
            { plugin_id: 'rfvp', family_id: 'fvp' },
            { plugin_id: 'rfvp-extra', family_id: 'fvp' },
          ],
        },
      }),
    ],
  });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].plugin_id, 'demo.fvp');
  assert.equal(entries[0].identity, null);
  assert.equal(entries[1].runtime.android_context, 'required');
  assert.equal(entries[1].identity?.release_sequence, 5);
});

test('core_repository.v2 rejects legacy schemas, bad descriptors, mobile bundles and repo mismatches', () => {
  const repo = (entries: unknown[]) => ({ schema: CORE_REPOSITORY_V2_SCHEMA, entries });

  assert.throws(
    () => parseCoreRepositoryV2({ schema: CORES_V2_SCHEMA, entries: [] }),
    /schema: expected shinki\.emu\.core_repository\.v2/,
  );
  assert.throws(() => parseCoreRepositoryV2(repo([runtimeEntry({ version: '0.0.0-local' })])), /0\.0\.0-local/);
  assert.throws(() => parseCoreRepositoryV2(repo([runtimeEntry({ abi: 'shinki.emu.native.c.v2' })])), /abi: expected/);
  assert.throws(() => parseCoreRepositoryV2(repo([runtimeEntry({ platform: 'linux-x86_64' })])), /platform: must match/);
  assert.throws(
    () =>
      parseCoreRepositoryV2(
        repo([
          runtimeEntry({
            platform: 'ios-aarch64',
            runtime: {
              display_name: 'iOS',
              target: 'aarch64-apple-ios',
              android_context: 'optional',
              implementations: [{ plugin_id: 'demo.fvp', family_id: 'fvp' }],
            },
          }),
        ]),
      ),
    /bundled mobile targets/,
  );
  assert.throws(
    () =>
      parseCoreRepositoryV2(
        repo([
          runtimeEntry({
            runtime: {
              display_name: 'Desktop',
              target: 'x86_64-pc-windows-msvc',
              android_context: 'required',
              implementations: [{ plugin_id: 'demo.fvp', family_id: 'fvp' }],
            },
          }),
        ]),
      ),
    /only valid on Android/,
  );
  assert.throws(
    () =>
      parseCoreRepositoryV2(
        repo([
          runtimeEntry({
            runtime: {
              display_name: 'Unsorted',
              target: 'x86_64-pc-windows-msvc',
              android_context: 'optional',
              implementations: [
                { plugin_id: 'b.core', family_id: 'fvp' },
                { plugin_id: 'a.core', family_id: 'fvp' },
              ],
            },
          }),
        ]),
      ),
    /strictly sorted/,
  );
  assert.throws(
    () =>
      parseCoreRepositoryV2(
        repo([
          runtimeEntry({
            url: `${ORG}other-repo/releases/download/1.2.3/demo.zip`,
          }),
        ]),
      ),
    /url: must start with/,
  );
  assert.throws(
    () =>
      parseCoreRepositoryV2(
        repo([
          runtimeEntry({
            url: `${ORG}demo-fvp/releases/download/1.2.3/demo.tar.gz`,
          }),
        ]),
      ),
    /valid \.zip release asset/,
  );
  assert.throws(
    () =>
      parseCoreRepositoryV2(
        repo([runtimeEntry({ repo: 'https://github.com/someone/demo-fvp' })]),
      ),
    /organization fork/,
  );
  assert.throws(() => parseCoreRepositoryV2(repo([runtimeEntry(), runtimeEntry()])), /duplicate release/);
  assert.equal(isCoreId('CON.fvp'), false);
  assert.equal(isCoreId('demo.fvp'), true);
});

test('site-sources.json validates metadata_v2 and defaults omitted flag to false', () => {
  const base = {
    roukaku_commit: FORK_REV,
    shinkiemu_commit: OWNED_REV,
    metadata_commit: OWNED_REV,
    manager_release_tag: null,
    generated_at: '2026-10-24T00:00:00Z',
  };
  assert.equal(parseSources(base).metadata_v2, false);
  assert.equal(parseSources({ ...base, metadata_v2: true }).metadata_v2, true);
  assert.throws(() => parseSources({ ...base, metadata_v2: 'true' }), /metadata_v2: must be a boolean/);
});

test('the synthetic v2 snapshot verifies cleanly alongside v1 with an empty runtime core feed', () => {
  const readV1 = (name: string) => readFileSync(new URL(`../fixtures/synthetic/data/${name}`, import.meta.url));
  const readV2 = (name: string) => readFileSync(new URL(`../fixtures/synthetic/data-v2/${name}`, import.meta.url));
  const sources = parseSources(JSON.parse(readV1('site-sources.json').toString('utf8')));
  assert.equal(sources.metadata_v2, true);
  const v1Index = parseIndex(JSON.parse(readV1('index.json').toString('utf8')));
  const v2Index = parseIndex(JSON.parse(readV2('index.json').toString('utf8')));
  assert.equal(v2Index.source_commit, v1Index.source_commit);
  for (const file of v2Index.files) {
    assert.notEqual(file.path, 'cores-v2.json');
    assert.notEqual(file.path, 'cores-v3.json');
    const bytes = readV2(file.path);
    assert.equal(bytes.length, file.size, file.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, file.path);
  }
  assert.deepEqual(parseCoreRepositoryV2(JSON.parse(readV2('cores.json').toString('utf8'))), []);
});

test('Web report parser requires browser evidence and a reviewed work type', () => {
  // Parser-only data. Never included in a site fixture or a published report.
  const proof = { kind: 'authorized-work', target: 'wasm32-unknown-emscripten', browser: 'Chrome 145',
    isolation: 'COOP + COEP', evidence: 'internal parser test' };
  const entry = {
    vn_id: 'v1', release_id: 'r1', emulator: 'example', emulator_version: '1.0', manager_version: '2',
    status: 'unplayable', issue: 1, updated_at_unix_ms: 1, platform: 'web', architecture: 'wasm32',
    variant: 'browser', notes: JSON.stringify(proof),
  };
  const parse = (changes = {}) => parseCompatibility({
    schema: COMPATIBILITY_V5_SCHEMA, entries: [{ ...entry, ...changes }],
  }, new Set(['example']));
  assert.equal(parse()[0].notes, 'Chrome 145 / wasm32-unknown-emscripten / COOP + COEP / internal parser test');
  for (const change of [{ kind: 'synthetic' }, { target: 'wasm64' }, { browser: '' }, { isolation: '' }, { evidence: '' }]) {
    assert.throws(() => parse({ notes: JSON.stringify({ ...proof, ...change }) }));
  }
  for (const change of [{ platform: 'android' }, { architecture: 'aarch64' }, { variant: 'device' },
    { issue: null }, { updated_at_unix_ms: 0 }, { manager_version: null }, { emulator_version: null }, { notes: 'bad' }]) {
    assert.throws(() => parse(change));
  }
});

test('internal synthetic input tests Web report validation only', () => {
  const proof = { kind: 'authorized-work', target: 'wasm32-unknown-emscripten', browser: 'Chrome 145',
    isolation: 'COOP + COEP', evidence: 'internal parser test' };
  const parse = (kind: string) => parseCompatibility({ schema: COMPATIBILITY_V5_SCHEMA, entries: [{
    vn_id: 'v1', release_id: 'r1', emulator: 'example', emulator_version: '1.0', manager_version: '2',
    status: 'unplayable', issue: 1, updated_at_unix_ms: 1, platform: 'web', architecture: 'wasm32',
    variant: 'browser', notes: JSON.stringify({ ...proof, kind }),
  }] }, new Set(['example']));
  assert.match(parse(proof.kind)[0].notes!, /Chrome 145/);
  assert.throws(() => parse('synthetic'), /verified work/);
});

test('one v3 version has independent native and browser slots', () => {
  const abi = 'shinki.emu.native.c.v4';
  const target = 'wasm32-unknown-emscripten';
  const native = { platform: 'windows', architecture: 'x86_64', target: 'x86_64-pc-windows-msvc',
    variant: 'desktop', abi_layout: null, release: runtimeEntry({ abi }) };
  const web = { platform: 'web', architecture: 'wasm32', target, variant: 'browser',
    abi_layout: '53484b4900040002', release: runtimeEntry({ abi, platform: 'web-wasm32',
      url: ORG + 'demo-fvp/releases/download/1.2.3/web.zip',
      runtime: { ...(native.release.runtime as object), target } }) };
  const parse = (item: unknown) => parseCoreRepositoryV3({schema: 'shinki.emu.core_repository.v3', entries: [native, item]});
  assert.equal(parse(web).length, 2);
  assert.throws(() => parse(native), /duplicate/);
  assert.throws(() => parse({ ...web, target: native.target }), /target/);
  assert.throws(() => parse({ ...web, abi_layout: null }), /layout/);
  for (const bad of [{ abi: CORE_ABI_V3 }, { sha256: 'bad' }, { url: 'https://example.org/latest' }]) {
    assert.throws(() => parse({ ...web, release: { ...web.release, ...bad } }));
  }
});

test('FlyingShine DSF releases bind to its designated owner repository', () => {
  assert.equal(
    designatedCoreRepo('shinki.emu.flyingshine-dsf'),
    `${ORG}shinki-emu-flyingshine-dsf`,
  );
  assert.equal(designatedCoreRepo('shinki.emu.flyingshine-dsf-unknown'), null);
});

test('v3 supplements admit only declared implementations and leave v2 untouched', () => {
  const base = JSON.parse(readFileSync(new URL('../fixtures/synthetic/data/patches-v2.json', import.meta.url), 'utf8'));
  const original = JSON.stringify(base);
  const entry = { ...base.entries[0], id: 'additional-patch', emulators: ['other-impl'] };
  const extra = { ...base, entries: [entry] };
  const cores = [{ runtime: { implementations: [{ plugin_id: 'other-impl' }] } }] as unknown as Parameters<typeof mergeV3PatchCatalog>[2];
  assert.equal(mergeV3PatchCatalog(base, extra, cores).patches.length, base.entries.length + 1);
  assert.equal(JSON.stringify(base), original);
  assert.throws(() => mergeV3PatchCatalog(base, extra, []), /unknown core/);
  assert.throws(() => mergeV3PatchCatalog(base, { ...extra, entries: [{ ...entry, id: base.entries[0].id }] }, cores), /duplicate patch/);
});
