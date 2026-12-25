//! Version of every core in the Manager's `build/cores.toml` (schema v2).
//! The inventory names cores and their attribution but carries no source
//! location, so each version comes from where the Manager itself takes it:
//! - Cores with `[cores.attribution]` are adapters of third-party engines.
//!   Their source is the reviewed producer pin in `build/core-producers.toml`;
//!   the label is the upstream ref, both short commits, and no synthetic
//!   number, exactly as the Manager displays it.
//! - First-party cores live in designated owner repositories. Their version is
//!   the newest release indexed in the Manager's public core catalog, and their
//!   revision is the commit that release's tag names in the repository that
//!   hosts the release assets. A core without an indexed release carries no
//!   version, revision or release.
//!
//! Typed provenance uses the same bounded Git-ref/repository validation as the
//! metadata consumer.

use anyhow::{Context, Result, ensure};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::{cmp::Ordering, collections::BTreeMap};

pub const CORE_VERSIONS_SCHEMA: &str = "shinki.portal.core_versions.v2";
const INVENTORY_SCHEMA: &str = "shinki.emu.build_cores.v2";
const CATALOG_SCHEMAS: [&str; 3] = [
    "shinki.emu.cores.v3",
    "shinki.emu.cores.v2",
    "shinki.emu.cores.v1",
];
const RUNTIME_CATALOG_SCHEMA: &str = "shinki.emu.core_repository.v2";
const ORG_PREFIX: &str = "https://github.com/Project-Shinkirou/";
/// Monorepo that published the first core releases before the owner split.
const LEGACY_RELEASE_REPO: &str = "ShinkiEMU";
/// Release repositories of first-party cores, as designated by the Manager's
/// catalog validation (`designated_release_repo`).
const FIRST_PARTY: [(&str, &str); 5] = [
    ("shinki.emu.adv32", "shinki-emu-adv32"),
    ("shinki.emu.cmvs", "shinki-emu-cmvs"),
    ("shinki.emu.flyingshine-dsf", "shinki-emu-flyingshine-dsf"),
    ("shinki.emu.lucifen", "shinki-emu-lucifen"),
    ("shinki.emu.musica", "shinki-emu-musica"),
];

#[derive(Deserialize)]
struct Inventory {
    schema: String,
    cores: Vec<InventoryCore>,
}

#[derive(Deserialize)]
struct InventoryCore {
    id: String,
    attribution: Option<Attribution>,
}

#[derive(Deserialize)]
struct Attribution {
    adapter_branch: String,
    release_sequence: u64,
    upstream_identity: UpstreamIdentity,
}

#[derive(Deserialize, Debug, PartialEq)]
struct UpstreamIdentity {
    repo: String,
    ref_kind: String,
    ref_name: String,
    commit: String,
}

/// One `build/core-producers.toml` table; other keys (`host_commit`) are not displayed.
#[derive(Deserialize)]
struct Producer {
    repo: String,
    commit: String,
}

#[derive(Deserialize)]
struct Catalog {
    schema: String,
    entries: Vec<CatalogEntry>,
}

#[derive(Deserialize)]
struct CatalogEntry {
    plugin_id: String,
    version: String,
    release_tag: String,
    url: String,
    identity: Option<serde_json::Value>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct CoreVersion {
    /// Source repository: the reviewed producer fork, or the first-party owner.
    pub repo: String,
    /// Commit in `release.repo` when `release` is set, otherwise in `repo`;
    /// `None` when a first-party core has no indexed release.
    pub rev: Option<String>,
    pub version: Option<String>,
    /// Indexed first-party release the version and revision come from.
    pub release: Option<Release>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Release {
    pub repo: String,
    pub tag: String,
}

#[derive(Serialize)]
pub struct CoreVersions {
    schema: &'static str,
    cores: BTreeMap<String, CoreVersion>,
}

fn github_repo(value: &str) -> bool {
    let Some(rest) = value.strip_prefix("https://github.com/") else {
        return false;
    };
    let mut parts = rest.split('/');
    let safe = |part: &str| {
        !part.is_empty() && part != "." && part != ".." && part.len() <= 100
            && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
    };
    matches!(
        (parts.next(), parts.next(), parts.next()),
        (Some(owner), Some(name), None) if safe(owner) && safe(name)
            && !name.get(name.len().saturating_sub(4)..).is_some_and(|suffix| suffix.eq_ignore_ascii_case(".git"))
    )
}

fn git_ref(value: &str) -> bool {
    !value.is_empty() && value.len() <= 256 && !value.contains("..") && !value.contains("@{")
        && value != "@" && !value.ends_with('.')
        && value.split('/').all(|part| {
            !part.is_empty() && !part.starts_with('.') && !part.ends_with(".lock")
                && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-+".contains(&byte))
        })
}

fn full_commit(value: &str) -> bool {
    value.len() == 40 && crate::snapshot::is_commit(value)
}

/// Readable label for a third-party adapter: the raw upstream ref, both short
/// commits and no synthetic version number. Ordering lives in the catalog's
/// `release_sequence`, not in this text.
fn external_version(core_id: &str, attribution: &Attribution, adapter_rev: &str) -> Result<String> {
    let upstream = &attribution.upstream_identity;
    ensure!(
        (1..=9_007_199_254_740_991).contains(&attribution.release_sequence),
        "core {core_id} release_sequence is out of range"
    );
    ensure!(
        matches!(upstream.ref_kind.as_str(), "tag" | "branch"),
        "core {core_id} upstream ref_kind is not tag or branch"
    );
    ensure!(
        git_ref(&upstream.ref_name),
        "core {core_id} upstream ref_name is not a safe Git ref"
    );
    ensure!(
        github_repo(&upstream.repo) && !upstream.repo.strip_prefix("https://github.com/")
            .and_then(|path| path.split_once('/'))
            .is_some_and(|(owner, _)| owner.eq_ignore_ascii_case("Project-Shinkirou")),
        "core {core_id} upstream repo is not an original GitHub repository"
    );
    ensure!(
        full_commit(&upstream.commit),
        "core {core_id} upstream commit is not a 40-character commit"
    );
    ensure!(
        git_ref(&attribution.adapter_branch),
        "core {core_id} adapter branch is not a safe Git ref"
    );
    Ok(format!(
        "{}@{} (adapter {})",
        upstream.ref_name,
        &upstream.commit[..12],
        &adapter_rev[..12]
    ))
}

/// SemVer 2.0.0 precedence; build metadata is parsed but never ordered.
#[derive(Debug, PartialEq, Eq)]
struct SemVer {
    core: (u64, u64, u64),
    pre: Vec<Identifier>,
}

/// Numeric identifiers order below alphanumeric ones (variant order).
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Identifier {
    Numeric(u64),
    Alphanumeric(String),
}

impl SemVer {
    fn parse(text: &str) -> Option<Self> {
        let numeric = |part: &str| {
            (!part.is_empty() && part.bytes().all(|b| b.is_ascii_digit())
                && (part == "0" || !part.starts_with('0')))
                .then(|| part.parse::<u64>().ok())
                .flatten()
        };
        fn identifiers(text: &str) -> Option<Vec<&str>> {
            text.split('.')
                .map(|part| {
                    (!part.is_empty() && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
                        .then_some(part)
                })
                .collect()
        }
        let (rest, build) = text.split_once('+').map_or((text, None), |(a, b)| (a, Some(b)));
        if let Some(build) = build {
            identifiers(build)?;
        }
        let (core, pre) = rest.split_once('-').map_or((rest, None), |(a, b)| (a, Some(b)));
        let mut parts = core.split('.');
        let core = (
            numeric(parts.next()?)?,
            numeric(parts.next()?)?,
            numeric(parts.next()?)?,
        );
        if parts.next().is_some() {
            return None;
        }
        let pre = match pre {
            None => Vec::new(),
            Some(pre) => identifiers(pre)?
                .into_iter()
                .map(|part| {
                    if part.bytes().all(|b| b.is_ascii_digit()) {
                        numeric(part).map(Identifier::Numeric)
                    } else {
                        Some(Identifier::Alphanumeric(part.to_owned()))
                    }
                })
                .collect::<Option<_>>()?,
        };
        Some(Self { core, pre })
    }
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> Ordering {
        self.core.cmp(&other.core).then_with(|| {
            match (self.pre.is_empty(), other.pre.is_empty()) {
                (true, true) => Ordering::Equal,
                (true, false) => Ordering::Greater,
                (false, true) => Ordering::Less,
                (false, false) => self.pre.cmp(&other.pre),
            }
        })
    }
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// The tag a first-party release must carry in the repository hosting it.
/// Owner repositories tag the bare version; the monorepo tagged
/// `core-<slug>-v<version>`. Any other name is rejected so that retired tag
/// schemes cannot stand in for a release.
fn expected_tag(id: &str, repo: &str, version: &str) -> String {
    if repo == LEGACY_RELEASE_REPO {
        format!("core-{}-v{version}", id.to_ascii_lowercase().replace(['.', '_'], "-"))
    } else {
        version.to_owned()
    }
}

/// Repository and tag of a catalog asset URL `ORG/<repo>/releases/download/<tag>/<asset>`.
fn release_location(url: &str) -> Option<(&str, &str)> {
    let (repo, path) = url.strip_prefix(ORG_PREFIX)?.split_once('/')?;
    let (tag, asset) = path.strip_prefix("releases/download/")?.split_once('/')?;
    let safe = |part: &str| {
        !part.is_empty() && part != "." && part != ".." && part.len() <= 256
            && part.bytes().all(|b| b.is_ascii_alphanumeric() || b"._+-".contains(&b))
    };
    (safe(repo) && safe(tag) && safe(asset)).then_some((repo, tag))
}

/// Newest indexed release of a first-party core across the v1/v3 catalog and
/// optional v2 runtime core repository: its SemVer, hosting repository and tag.
/// Every platform entry of that version must name the same release.
fn first_party_release<'a>(
    id: &str,
    owner: &str,
    catalogs: &'a [&'a Catalog],
) -> Result<Option<(&'a str, &'a str, &'a str)>> {
    let mut newest: Option<(SemVer, &str, &str, &str)> = None;
    for entry in catalogs
        .iter()
        .flat_map(|catalog| catalog.entries.iter())
        .filter(|entry| entry.plugin_id == id)
    {
        let context = || format!("first-party core {id} catalog release {}", entry.version);
        ensure!(entry.identity.is_none(), "{} carries a third-party identity", context());
        let version = SemVer::parse(&entry.version)
            .with_context(|| format!("{} is not SemVer", context()))?;
        let (repo, tag) = release_location(&entry.url)
            .with_context(|| format!("{} has no organization release URL", context()))?;
        ensure!(
            repo == owner || repo == LEGACY_RELEASE_REPO,
            "{} is hosted in {repo}, not its owner repository {owner}",
            context()
        );
        ensure!(
            tag == entry.release_tag && tag == expected_tag(id, repo, &entry.version),
            "{} has release tag {}, expected {}",
            context(),
            entry.release_tag,
            expected_tag(id, repo, &entry.version)
        );
        match newest.as_ref().map(|(current, ..)| version.cmp(current)) {
            None | Some(Ordering::Greater) => {
                newest = Some((version, entry.version.as_str(), repo, tag));
            }
            Some(Ordering::Equal) => {
                let (_, text, current_repo, current_tag) = newest.as_ref().unwrap();
                ensure!(
                    (*text, *current_repo, *current_tag) == (entry.version.as_str(), repo, tag),
                    "{} disagrees with another entry of the same precedence",
                    context()
                );
            }
            Some(Ordering::Less) => {}
        }
    }
    Ok(newest.map(|(_, version, repo, tag)| (version, repo, tag)))
}

#[derive(Deserialize)]
struct GitObjectRef {
    object: GitObject,
}

#[derive(Deserialize)]
struct GitObject {
    sha: String,
    #[serde(rename = "type")]
    kind: String,
}

/// Commit the tag `tag` names in `Project-Shinkirou/<repo>`, peeling annotated
/// tags. A missing tag or any other object is an error, never a guess.
pub fn tag_commit(client: &Client, token: Option<&str>, repo: &str, tag: &str) -> Result<String> {
    let context = || format!("resolving tag {tag} in Project-Shinkirou/{repo}");
    let parse = |bytes: Vec<u8>| -> Result<GitObject> {
        Ok(serde_json::from_slice::<GitObjectRef>(&bytes)?.object)
    };
    let mut object = parse(crate::site::github_api(
        client,
        token,
        &format!("repos/Project-Shinkirou/{repo}/git/ref/tags/{tag}"),
    )
    .with_context(context)?)
    .with_context(context)?;
    // Annotated tags may point at further tags; GitHub bounds nothing, so we do.
    for _ in 0..4 {
        if object.kind != "tag" {
            break;
        }
        ensure!(full_commit(&object.sha), "{}: invalid tag object", context());
        object = parse(crate::site::github_api(
            client,
            token,
            &format!("repos/Project-Shinkirou/{repo}/git/tags/{}", object.sha),
        )
        .with_context(context)?)
        .with_context(context)?;
    }
    ensure!(
        object.kind == "commit" && full_commit(&object.sha),
        "{}: tag does not name a commit",
        context()
    );
    Ok(object.sha)
}

/// `inventory` is `build/cores.toml`, `producers` is
/// `build/core-producers.toml`, `catalog` is the newest v1/v3 core catalog,
/// and `runtime_catalog` is the optional v2 runtime core repository (`v2/cores.json`).
/// `tag_commit(repo, tag)` resolves a release tag in `Project-Shinkirou/<repo>`;
/// it runs once per first-party core with an indexed release.
pub fn core_versions(
    inventory: &str,
    producers: &str,
    catalog: &[u8],
    runtime_catalog: Option<&[u8]>,
    tag_commit: &mut dyn FnMut(&str, &str) -> Result<String>,
) -> Result<CoreVersions> {
    let inventory: Inventory = toml::from_str(inventory).context("parsing build/cores.toml")?;
    ensure!(
        inventory.schema == INVENTORY_SCHEMA,
        "build/cores.toml schema {} is not {INVENTORY_SCHEMA}",
        inventory.schema
    );
    let producers: BTreeMap<String, Producer> =
        toml::from_str(producers).context("parsing build/core-producers.toml")?;
    let catalog: Catalog = serde_json::from_slice(catalog).context("parsing the core catalog")?;
    ensure!(
        CATALOG_SCHEMAS.contains(&catalog.schema.as_str()),
        "unsupported core catalog schema {}",
        catalog.schema
    );
    let runtime_catalog: Option<Catalog> = runtime_catalog
        .map(|bytes| -> Result<Catalog> {
            let parsed: Catalog =
                serde_json::from_slice(bytes).context("parsing the v2 runtime core catalog")?;
            ensure!(
                parsed.schema == RUNTIME_CATALOG_SCHEMA,
                "unsupported v2 runtime core catalog schema {}",
                parsed.schema
            );
            Ok(parsed)
        })
        .transpose()?;
    let mut catalogs = vec![&catalog];
    if let Some(runtime) = runtime_catalog.as_ref() {
        catalogs.push(runtime);
    }
    let mut cores = BTreeMap::new();
    for core in &inventory.cores {
        let id = &core.id;
        let resolved = match &core.attribution {
            Some(attribution) => {
                let producer = producers
                    .get(id)
                    .with_context(|| format!("core {id} has no reviewed producer in build/core-producers.toml"))?;
                ensure!(
                    github_repo(&producer.repo)
                        && producer.repo.strip_prefix(ORG_PREFIX).is_some_and(|name| !name.contains('/')),
                    "core {id} producer is not an organization repository"
                );
                ensure!(
                    full_commit(&producer.commit),
                    "core {id} producer commit is not a 40-character commit"
                );
                CoreVersion {
                    repo: producer.repo.clone(),
                    rev: Some(producer.commit.clone()),
                    version: Some(external_version(id, attribution, &producer.commit)?),
                    release: None,
                }
            }
            None => {
                let owner = FIRST_PARTY
                    .iter()
                    .find_map(|(core, repo)| (core == id).then_some(*repo))
                    .with_context(|| {
                        format!("first-party core {id} has no designated owner repository in xtask/src/versions.rs")
                    })?;
                match first_party_release(id, owner, &catalogs)? {
                    Some((version, repo, tag)) => CoreVersion {
                        repo: format!("{ORG_PREFIX}{owner}"),
                        rev: Some(
                            tag_commit(repo, tag)
                                .with_context(|| format!("core {id} release {tag}"))?,
                        ),
                        version: Some(version.to_owned()),
                        release: Some(Release {
                            repo: format!("{ORG_PREFIX}{repo}"),
                            tag: tag.to_owned(),
                        }),
                    },
                    None => CoreVersion {
                        repo: format!("{ORG_PREFIX}{owner}"),
                        rev: None,
                        version: None,
                        release: None,
                    },
                }
            }
        };
        if let Some(rev) = &resolved.rev {
            ensure!(full_commit(rev), "core {id} resolved revision {rev} is not a commit");
        }
        ensure!(cores.insert(id.clone(), resolved).is_none(), "duplicate core {id}");
    }
    Ok(CoreVersions {
        schema: CORE_VERSIONS_SCHEMA,
        cores,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use anyhow::bail;
    use serde_json::json;

    const RFVP_ADAPTER: &str = "1397b5179737c5e0865d6c464adcafb292f4f3d8";
    const LEAF_ADAPTER: &str = "6328dcd208307c50550ccd046a3d560f2ea733de";
    const CMVS_TAG_COMMIT: &str = "a8947fe00000000000000000000000000000000a";
    const MUSICA_TAG_COMMIT: &str = "35e45da00000000000000000000000000000000b";

    // Shaped like the Manager's v2 inventory: no manifests or source tables.
    const INVENTORY: &str = r#"
schema = "shinki.emu.build_cores.v2"

[[cores]]
id = "rfvp"
family_id = "fvp"
supported_targets = ["x86_64-pc-windows-msvc"]
ios_framework = true
[cores.attribution]
adapter_branch = "fix/sakura-font"
release_sequence = 4
upstream_identity = { repo = "https://github.com/xmoezzz/rfvp", ref_kind = "tag", ref_name = "0.7.0", commit = "99435f22e94eaec27c0c1b9f22cc2a6b1910d7d1" }
[[cores.blocked]]
target = "aarch64-apple-ios"
reason = "Bundled as a signed iOS Manager framework."

[[cores]]
id = "whitealbum2-Android"
family_id = "leaf"
supported_targets = ["x86_64-pc-windows-msvc"]
[cores.attribution]
adapter_branch = "main"
release_sequence = 1
upstream_identity = { repo = "https://github.com/dorakyuraduang/whitealbum2-Android", ref_kind = "branch", ref_name = "main", commit = "e5b9dcd22123fdb51a5c3db24d76f81afbb3ce68" }

[[cores]]
id = "shinki.emu.cmvs"
family_id = "cmvs"
supported_targets = ["x86_64-pc-windows-msvc"]
ohos_hap = { library = "libshinki_emu_core_cmvs.so", abis = ["arm64-v8a"] }

[[cores]]
id = "shinki.emu.musica"
family_id = "musica"
supported_targets = ["x86_64-pc-windows-msvc"]

[[cores]]
id = "shinki.emu.adv32"
family_id = "adv32"
supported_targets = ["x86_64-pc-windows-msvc"]
"#;

    fn producers() -> String {
        format!(
            "[rfvp]\nrepo = \"https://github.com/Project-Shinkirou/rfvp\"\ncommit = \"{RFVP_ADAPTER}\"\n\
             [whitealbum2-Android]\nrepo = \"https://github.com/Project-Shinkirou/whitealbum2-Android\"\ncommit = \"{LEAF_ADAPTER}\"\n\
             [krkr2]\nrepo = \"https://github.com/Project-Shinkirou/krkr2\"\ncommit = \"{}\"\nhost_commit = \"{}\"\n",
            "3".repeat(40),
            "4".repeat(40)
        )
    }

    fn entry(id: &str, platform: &str, version: &str, repo: &str, tag: &str) -> serde_json::Value {
        json!({
            "plugin_id": id, "display_name": id, "family_name": id, "version": version,
            "abi": "shinki.emu.native.c.v3", "platform": platform,
            "url": format!("{ORG_PREFIX}{repo}/releases/download/{tag}/core-{platform}.zip"),
            "sha256": "b".repeat(64), "size": 1, "license": "MIT", "release_tag": tag,
        })
    }

    fn catalog() -> serde_json::Value {
        let rfvp_label = "tag-0-7-0-a36d77d08618f0f35d0dafb9c8acfca19defd97ed630bf3c3a3da362fac43ca9";
        let mut rfvp = entry("rfvp", "windows-x86_64", rfvp_label, "rfvp", "0.7.0-shinki-4");
        rfvp["identity"] = json!({ "release_sequence": 4 });
        json!({ "schema": "shinki.emu.cores.v3", "entries": [
            rfvp,
            entry("shinki.emu.cmvs", "windows-x86_64", "0.1.0-beta.4", "ShinkiEMU", "core-shinki-emu-cmvs-v0.1.0-beta.4"),
            entry("shinki.emu.cmvs", "windows-x86_64", "0.1.0-beta.5", "shinki-emu-cmvs", "0.1.0-beta.5"),
            entry("shinki.emu.cmvs", "android-aarch64", "0.1.0-beta.5", "shinki-emu-cmvs", "0.1.0-beta.5"),
            entry("shinki.emu.cmvs", "linux-x86_64", "0.1.0-beta.10", "shinki-emu-cmvs", "0.1.0-beta.10"),
            entry("shinki.emu.musica", "windows-x86_64", "0.1.0-beta.5", "ShinkiEMU", "core-shinki-emu-musica-v0.1.0-beta.5"),
            entry("shinki.emu.musica", "linux-x86_64", "0.1.0-beta.5", "ShinkiEMU", "core-shinki-emu-musica-v0.1.0-beta.5"),
        ]})
    }

    fn produce(
        inventory: &str,
        producers: &str,
        catalog: &serde_json::Value,
    ) -> (Result<serde_json::Value>, Vec<(String, String)>) {
        produce_with_runtime(inventory, producers, catalog, None)
    }

    fn produce_with_runtime(
        inventory: &str,
        producers: &str,
        catalog: &serde_json::Value,
        runtime_catalog: Option<&serde_json::Value>,
    ) -> (Result<serde_json::Value>, Vec<(String, String)>) {
        let mut lookups = Vec::new();
        let runtime_bytes = runtime_catalog.map(|value| serde_json::to_vec(value).unwrap());
        let result = core_versions(
            inventory,
            producers,
            &serde_json::to_vec(catalog).unwrap(),
            runtime_bytes.as_deref(),
            &mut |repo, tag| {
                lookups.push((repo.to_owned(), tag.to_owned()));
                match (repo, tag) {
                    ("shinki-emu-cmvs", "0.1.0-beta.10") => Ok(CMVS_TAG_COMMIT.into()),
                    ("shinki-emu-cmvs", "0.1.0-beta.12") => Ok("9".repeat(40)),
                    ("ShinkiEMU", "core-shinki-emu-musica-v0.1.0-beta.5") => Ok(MUSICA_TAG_COMMIT.into()),
                    _ => bail!("tag {tag} does not exist in {repo}"),
                }
            },
        )
        .map(|versions| serde_json::to_value(versions).unwrap());
        (result, lookups)
    }

    #[test]
    fn current_inventory_uses_producer_pins_and_indexed_owner_releases() {
        let (versions, lookups) = produce(INVENTORY, &producers(), &catalog());
        assert_eq!(
            versions.unwrap(),
            json!({ "schema": CORE_VERSIONS_SCHEMA, "cores": {
                "rfvp": {
                    "repo": "https://github.com/Project-Shinkirou/rfvp",
                    "rev": RFVP_ADAPTER,
                    "version": "0.7.0@99435f22e94e (adapter 1397b5179737)",
                    "release": null,
                },
                "whitealbum2-Android": {
                    "repo": "https://github.com/Project-Shinkirou/whitealbum2-Android",
                    "rev": LEAF_ADAPTER,
                    "version": "main@e5b9dcd22123 (adapter 6328dcd20830)",
                    "release": null,
                },
                "shinki.emu.cmvs": {
                    "repo": "https://github.com/Project-Shinkirou/shinki-emu-cmvs",
                    "rev": CMVS_TAG_COMMIT,
                    "version": "0.1.0-beta.10",
                    "release": { "repo": "https://github.com/Project-Shinkirou/shinki-emu-cmvs", "tag": "0.1.0-beta.10" },
                },
                "shinki.emu.musica": {
                    "repo": "https://github.com/Project-Shinkirou/shinki-emu-musica",
                    "rev": MUSICA_TAG_COMMIT,
                    "version": "0.1.0-beta.5",
                    "release": { "repo": "https://github.com/Project-Shinkirou/ShinkiEMU", "tag": "core-shinki-emu-musica-v0.1.0-beta.5" },
                },
                "shinki.emu.adv32": {
                    "repo": "https://github.com/Project-Shinkirou/shinki-emu-adv32",
                    "rev": null,
                    "version": null,
                    "release": null,
                },
            }})
        );
        // One lookup per indexed release, however many platforms it covers.
        assert_eq!(
            lookups,
            [
                ("shinki-emu-cmvs".into(), "0.1.0-beta.10".into()),
                ("ShinkiEMU".into(), "core-shinki-emu-musica-v0.1.0-beta.5".into()),
            ]
        );
    }

    #[test]
    fn unresolvable_or_misplaced_releases_fail_instead_of_guessing() {
        let mut catalog = catalog();
        catalog["entries"][4] = entry("shinki.emu.cmvs", "linux-x86_64", "0.1.0-beta.11", "shinki-emu-cmvs", "0.1.0-beta.11");
        assert!(produce(INVENTORY, &producers(), &catalog).0.is_err(), "missing tag");
        for (repo, tag) in [
            ("shinki-emu-musica", "0.1.0-beta.11"),
            ("shinki-emu-cmvs", "v0.1.0-beta.11"),
            ("shinki-emu-cmvs", "emu-v0.1.0-beta.11"),
            ("ShinkiEMU", "0.1.0-beta.11"),
        ] {
            let mut catalog = self::catalog();
            catalog["entries"][4] = entry("shinki.emu.cmvs", "linux-x86_64", "0.1.0-beta.11", repo, tag);
            assert!(produce(INVENTORY, &producers(), &catalog).0.is_err(), "{repo} {tag}");
        }
        let mut catalog = self::catalog();
        catalog["entries"][4]["release_tag"] = "0.1.0-beta.9".into();
        assert!(produce(INVENTORY, &producers(), &catalog).0.is_err(), "tag differs from URL");
        let mut catalog = self::catalog();
        catalog["entries"][3] = entry(
            "shinki.emu.cmvs",
            "android-aarch64",
            "0.1.0-beta.5",
            "ShinkiEMU",
            "core-shinki-emu-cmvs-v0.1.0-beta.5",
        );
        assert!(produce(INVENTORY, &producers(), &catalog).0.is_err(), "same version, two tags");
        let mut catalog = self::catalog();
        catalog["entries"][2]["identity"] = json!({ "release_sequence": 1 });
        assert!(produce(INVENTORY, &producers(), &catalog).0.is_err(), "first-party identity");
        let mut catalog = self::catalog();
        catalog["schema"] = "shinki.emu.cores.v4".into();
        assert!(produce(INVENTORY, &producers(), &catalog).0.is_err(), "catalog schema");
    }

    #[test]
    fn inventory_and_producers_must_describe_every_core() {
        let missing = producers().replace("[whitealbum2-Android]", "[shinki-leaf]");
        assert!(produce(INVENTORY, &missing, &catalog()).0.is_err());
        for repo in ["https://github.com/dorakyuraduang/whitealbum2-Android", "https://github.com/Project-Shinkirou/whitealbum2-Android.git"] {
            let foreign = producers().replace("https://github.com/Project-Shinkirou/whitealbum2-Android", repo);
            assert!(produce(INVENTORY, &foreign, &catalog()).0.is_err(), "{repo}");
        }
        let short = producers().replace(LEAF_ADAPTER, &LEAF_ADAPTER[..12]);
        assert!(produce(INVENTORY, &short, &catalog()).0.is_err());
        let unknown = format!("{INVENTORY}\n[[cores]]\nid = \"shinki.emu.unknown\"\n");
        assert!(produce(&unknown, &producers(), &catalog()).0.is_err());
        let legacy = INVENTORY.replace("build_cores.v2", "build_cores.v1");
        assert!(produce(&legacy, &producers(), &catalog()).0.is_err());
        let duplicate = format!("{INVENTORY}\n[[cores]]\nid = \"shinki.emu.adv32\"\n");
        assert!(produce(&duplicate, &producers(), &catalog()).0.is_err());
    }

    #[test]
    fn attribution_label_tracks_ref_and_rejects_invalid_provenance() {
        let branch = INVENTORY.replace(r#"ref_kind = "tag", ref_name = "0.7.0""#, r#"ref_kind = "branch", ref_name = "feature/save-load""#);
        let versions = produce(&branch, &producers(), &catalog()).0.unwrap();
        assert_eq!(versions["cores"]["rfvp"]["version"], "feature/save-load@99435f22e94e (adapter 1397b5179737)");
        for reference in ["../next", "main/../../other", "/main", "main.lock", ".hidden/next", "main\\\\next", "@", "main@{1}"] {
            let invalid = INVENTORY.replace(r#"ref_name = "0.7.0""#, &format!("ref_name = \"{reference}\""));
            assert!(produce(&invalid, &producers(), &catalog()).0.is_err(), "{reference}");
        }
        for repository in ["https://github.com/project-shinkirou/rfvp", "https://github.com/./engine", "https://github.com/example/engine.git"] {
            let invalid = INVENTORY.replace("https://github.com/xmoezzz/rfvp", repository);
            assert!(produce(&invalid, &producers(), &catalog()).0.is_err(), "{repository}");
        }
        for sequence in ["0", "9007199254740992"] {
            let invalid = INVENTORY.replace("release_sequence = 4", &format!("release_sequence = {sequence}"));
            assert!(produce(&invalid, &producers(), &catalog()).0.is_err(), "{sequence}");
        }
        let invalid = INVENTORY.replace(r#"adapter_branch = "main""#, r#"adapter_branch = "../main""#);
        assert!(produce(&invalid, &producers(), &catalog()).0.is_err());
    }

    #[test]
    fn semver_precedence_matches_the_specification() {
        let order = ["0.1.0-alpha", "0.1.0-alpha.1", "0.1.0-alpha.beta", "0.1.0-beta.5", "0.1.0-beta.10", "0.1.0", "0.1.1", "1.0.0"];
        for pair in order.windows(2) {
            assert!(SemVer::parse(pair[0]).unwrap() < SemVer::parse(pair[1]).unwrap(), "{pair:?}");
        }
        assert_eq!(
            SemVer::parse("1.0.0+build.1").unwrap().cmp(&SemVer::parse("1.0.0").unwrap()),
            Ordering::Equal
        );
        for invalid in ["01.0.0", "1.0", "1.0.0.0", "1.0.0-", "1.0.0-01", "1.0.0-a..b", "1.0.0+", "v1.0.0"] {
            assert!(SemVer::parse(invalid).is_none(), "{invalid}");
        }
    }

    #[test]
    fn v2_runtime_catalog_releases_supersede_older_v1_first_party_versions() {
        let runtime = json!({
            "schema": RUNTIME_CATALOG_SCHEMA,
            "entries": [
                entry("shinki.emu.cmvs", "windows-x86_64", "0.1.0-beta.12", "shinki-emu-cmvs", "0.1.0-beta.12"),
            ],
        });
        let (versions, lookups) = produce_with_runtime(INVENTORY, &producers(), &catalog(), Some(&runtime));
        let versions = versions.unwrap();
        assert_eq!(versions["cores"]["shinki.emu.cmvs"]["version"], "0.1.0-beta.12");
        assert_eq!(versions["cores"]["shinki.emu.cmvs"]["release"]["tag"], "0.1.0-beta.12");
        assert!(lookups.contains(&("shinki-emu-cmvs".into(), "0.1.0-beta.12".into())));
    }
}
