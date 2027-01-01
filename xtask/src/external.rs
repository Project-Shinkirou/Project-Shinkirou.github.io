//! Build-time facts from outside the product checkouts: the latest published
//! ShinkiEMU Manager release (GitHub Releases), VNDB titles for every work
//! and release the metadata snapshot refers to, and VNDB release counts for
//! every engine family in `build/cores.toml`. All are fetched once by
//! `site prepare`; a failure fails the build instead of shipping guessed data.

use anyhow::{Context, Result, bail, ensure};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const GITHUB_API: &str = "https://api.github.com/repos/Project-Shinkirou/ShinkiEMU";
const DOWNLOAD_PREFIX: &str = "https://github.com/Project-Shinkirou/ShinkiEMU/releases/download/";
const VNDB_API: &str = "https://api.vndb.org/kana";
/// VNDB caps `results` at 100 per request.
const VNDB_PAGE: usize = 100;

pub const MANAGER_RELEASE_SCHEMA: &str = "shinki.portal.manager_release.v1";
pub const VNDB_SCHEMA: &str = "shinki.portal.vndb_titles.v1";
pub const VNDB_COVERAGE_SCHEMA: &str = "shinki.portal.vndb_coverage.v1";

/// VNDB release `engine` strings for each `family_name` in ShinkiEMU
/// `build/cores.toml`. The strings must match vndb.org/r/engines exactly:
/// lookalikes such as `Siglus`, `Artemis`, `SoftPAL`, `BGI` or `MAGES.` match
/// no release. `RealLive` is Key's older engine, not SiglusEngine, and stays out.
const VNDB_ENGINES: &[(&str, &[&str])] = &[
    ("FVP", &["FVP"]),
    ("SiglusEngine", &["SiglusEngine"]),
    ("Artemis", &["Artemis Engine"]),
    ("Musica", &["Musica"]),
    ("SoftPAL", &["Softpal ADV System"]),
    ("KiriKiri", &["KiriKiri"]),
    ("Ethornell / BGI", &["BGI/Ethornell"]),
    ("CMVS", &["CMVS"]),
    // CMVS is counted in its own row; this shared family contributes CVNS.
    ("CMVS / CVNS", &["CVNS"]),
    ("ADV32", &["adv32"]),
    ("Lucifen", &["Lucifen"]),
    ("FlyingShine DSF", &["FS"]),
    ("MAGES.", &["MAGES. Engine"]),
    ("Ren’Py", &["Ren'Py"]),
    // Multi-engine CrySirror core: count only exact VNDB engine strings not
    // already covered by a dedicated family above, so no release counts twice.
    (
        "CrySirror",
        &[
            "QLIE",
            "AVG32",
            "RealLive",
            "CatSystem2",
            "Majiro",
            "System-NNN",
            "codeX RScript",
            "N2System",
            "Malie",
            "ExHibit",
            "Cocos2d",
            "TyranoScript",
            "Unity",
            "Flash Player",
        ],
    ),
];

#[derive(Serialize)]
pub struct ManagerReleaseFile {
    schema: &'static str,
    release: Option<ManagerRelease>,
}

#[derive(Serialize)]
pub struct ManagerRelease {
    pub tag: String,
    pub version: String,
    pub prerelease: bool,
    pub published_at: String,
    pub html_url: String,
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Serialize)]
pub struct ReleaseAsset {
    pub name: String,
    pub url: String,
    pub size: u64,
    /// GitHub's asset digest without the `sha256:` prefix, when GitHub reports one.
    pub sha256: Option<String>,
}

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    published_at: Option<String>,
    html_url: String,
    assets: Vec<GhAsset>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    size: u64,
    browser_download_url: String,
    digest: Option<String>,
}

fn github_get(client: &Client, token: Option<&str>, url: &str) -> Result<Vec<u8>> {
    let mut request = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    crate::snapshot::read_bounded(request.send()?.error_for_status()?, 8 * 1024 * 1024)
}

fn manager_version(release: &GhRelease) -> Option<&str> {
    let legacy = release.tag_name.strip_prefix("manager-v");
    let version = legacy.unwrap_or(&release.tag_name);
    if !(1..=64).contains(&version.len())
        || !version.as_bytes()[0].is_ascii_digit()
        || !version
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b".+-".contains(&byte))
    {
        return None;
    }
    // A standalone Web release can be newer than every desktop/mobile build.
    // Match the native package names consumed by classifyAsset in site-data.ts.
    let prefix = format!("ShinkiEMU-Manager-{version}-");
    (legacy.is_some()
        || release.assets.iter().any(|asset| {
            matches!(
                asset.name.strip_prefix(&prefix),
                Some(
                    "windows-x86_64.zip"
                        | "windows-aarch64.zip"
                        | "linux-x86_64.zip"
                        | "linux-aarch64.zip"
                        | "linux-x86_64.AppImage"
                        | "macos-universal.dmg"
                        | "android-universal.apk"
                        | "ios-aarch64-device-sideload.ipa"
                        | "ohos-aarch64-debug-test-signed.hap"
                )
            )
        }))
    .then_some(version)
}

/// Newest published native Manager release, including old prefixed tags.
pub fn latest_manager_release(
    client: &Client,
    token: Option<&str>,
) -> Result<Option<ManagerRelease>> {
    let bytes = github_get(
        client,
        token,
        &format!("{GITHUB_API}/releases?per_page=100"),
    )
    .context("listing ShinkiEMU releases")?;
    let releases: Vec<GhRelease> = serde_json::from_slice(&bytes)?;
    select_manager_release(releases)
}

fn select_manager_release(releases: Vec<GhRelease>) -> Result<Option<ManagerRelease>> {
    let newest = releases
        .into_iter()
        .filter(|release| !release.draft)
        .filter_map(|mut release| {
            let published_at = release.published_at.take()?;
            let version = manager_version(&release)?.to_owned();
            Some((published_at, version, release))
        })
        .max_by(|(a, ..), (b, ..)| a.cmp(b));
    let Some((published_at, version, release)) = newest else {
        return Ok(None);
    };
    let assets = release
        .assets
        .into_iter()
        .map(|asset| {
            ensure!(
                asset.browser_download_url
                    == format!("{DOWNLOAD_PREFIX}{}/{}", release.tag_name, asset.name),
                "release asset {} is not served from the ShinkiEMU release downloads",
                asset.name
            );
            let sha256 = match asset.digest {
                None => None,
                Some(digest) => Some(
                    digest
                        .strip_prefix("sha256:")
                        .filter(|hex| hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
                        .with_context(|| format!("unexpected digest for asset {}", asset.name))?
                        .to_ascii_lowercase(),
                ),
            };
            Ok(ReleaseAsset {
                name: asset.name,
                url: asset.browser_download_url,
                size: asset.size,
                sha256,
            })
        })
        .collect::<Result<_>>()?;
    Ok(Some(ManagerRelease {
        tag: release.tag_name,
        version,
        prerelease: release.prerelease,
        published_at,
        html_url: release.html_url,
        assets,
    }))
}

pub fn manager_release_file(release: Option<ManagerRelease>) -> ManagerReleaseFile {
    ManagerReleaseFile {
        schema: MANAGER_RELEASE_SCHEMA,
        release,
    }
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Cover {
    /// VNDB thumbnail URL (`https://t.vndb.org/...`).
    pub url: String,
    pub width: u32,
    pub height: u32,
    /// True when VNDB flags the cover as suggestive/explicit (`sexual >= 1`) or violent (`violence >= 1`).
    #[serde(default, skip_serializing_if = "is_false")]
    pub sensitive: bool,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Title {
    /// VNDB main title (romanized when the original script is not Latin).
    pub title: String,
    /// Title in the original script, when it differs.
    pub alttitle: Option<String>,
    /// VNDB cover thumbnail for visual novels (`vn` endpoint only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover: Option<Cover>,
}

#[derive(Serialize)]
pub struct VndbTitles {
    schema: &'static str,
    vn: BTreeMap<String, Title>,
    release: BTreeMap<String, Title>,
}

#[derive(Deserialize)]
struct VndbPage {
    results: Vec<VndbItem>,
}

#[derive(Deserialize)]
struct VndbImage {
    thumbnail: Option<String>,
    thumbnail_dims: Option<[u32; 2]>,
    sexual: Option<f64>,
    violence: Option<f64>,
}

#[derive(Deserialize)]
struct VndbItem {
    id: String,
    title: String,
    alttitle: Option<String>,
    #[serde(default)]
    image: Option<VndbImage>,
}

fn parse_vndb_cover(image: Option<VndbImage>) -> Result<Option<Cover>> {
    let Some(image) = image else {
        return Ok(None);
    };
    let (Some(url), Some([width, height])) = (image.thumbnail, image.thumbnail_dims) else {
        return Ok(None);
    };
    ensure!(
        url.starts_with("https://t.vndb.org/")
            && !url.contains('#')
            && !url.contains('@')
            && width > 0
            && height > 0,
        "unexpected VNDB cover thumbnail: {url} ({width}x{height})"
    );
    let sensitive = image.sexual.unwrap_or(0.0) >= 1.0 || image.violence.unwrap_or(0.0) >= 1.0;
    Ok(Some(Cover {
        url,
        width,
        height,
        sensitive,
    }))
}

fn vndb_query(
    client: &Client,
    endpoint: &str,
    ids: &BTreeSet<String>,
) -> Result<BTreeMap<String, Title>> {
    let mut titles = BTreeMap::new();
    let ids: Vec<&String> = ids.iter().collect();
    let fields = if endpoint == "vn" {
        "title, alttitle, image.thumbnail, image.thumbnail_dims, image.sexual, image.violence"
    } else {
        "title, alttitle"
    };
    for chunk in ids.chunks(VNDB_PAGE) {
        let filters: Vec<Value> = chunk.iter().map(|id| json!(["id", "=", id])).collect();
        let filters = if filters.len() == 1 {
            filters.into_iter().next().unwrap()
        } else {
            let mut or = vec![json!("or")];
            or.extend(filters);
            Value::Array(or)
        };
        let response = client
            .post(format!("{VNDB_API}/{endpoint}"))
            .json(&json!({ "filters": filters, "fields": fields, "results": VNDB_PAGE }))
            .send()
            .with_context(|| format!("querying VNDB /{endpoint}"))?
            .error_for_status()
            .with_context(|| format!("VNDB /{endpoint} request failed"))?;
        let page: VndbPage =
            serde_json::from_slice(&crate::snapshot::read_bounded(response, 4 * 1024 * 1024)?)?;
        for item in page.results {
            let alttitle = item
                .alttitle
                .filter(|alt| !alt.trim().is_empty() && *alt != item.title);
            let cover = if endpoint == "vn" {
                parse_vndb_cover(item.image)?
            } else {
                None
            };
            titles.insert(
                item.id,
                Title {
                    title: item.title,
                    alttitle,
                    cover,
                },
            );
        }
    }
    let missing: Vec<&str> = ids
        .iter()
        .filter(|id| !titles.contains_key(id.as_str()))
        .map(|id| id.as_str())
        .collect();
    if !missing.is_empty() {
        bail!("VNDB /{endpoint} has no entry for {}", missing.join(", "));
    }
    Ok(titles)
}

/// Every `vn_id`/`release_id` referenced by compatibility reports and patches,
/// including the releases bound by `patches-v2.json` when the snapshot has one.
pub fn referenced_ids(
    compatibility: &Value,
    patches: &Value,
    patches_v2: Option<&Value>,
) -> Result<(BTreeSet<String>, BTreeSet<String>)> {
    let mut vn = BTreeSet::new();
    let mut release = BTreeSet::new();
    let entries = |value: &Value, name: &str| -> Result<Vec<Value>> {
        value["entries"]
            .as_array()
            .cloned()
            .with_context(|| format!("{name} has no entries array"))
    };
    for entry in entries(compatibility, "compatibility.json")? {
        vn.insert(
            entry["vn_id"]
                .as_str()
                .context("compatibility vn_id")?
                .to_owned(),
        );
        release.insert(
            entry["release_id"]
                .as_str()
                .context("compatibility release_id")?
                .to_owned(),
        );
    }
    for entry in entries(patches, "patches.json")? {
        for id in entry["vn_ids"].as_array().context("patch vn_ids")? {
            vn.insert(id.as_str().context("patch vn_id")?.to_owned());
        }
        for id in entry["release_ids"]
            .as_array()
            .context("patch release_ids")?
        {
            release.insert(id.as_str().context("patch release_id")?.to_owned());
        }
    }
    if let Some(patches_v2) = patches_v2 {
        for entry in entries(patches_v2, "patches-v2.json")? {
            for bound in entry["releases"].as_array().context("patch releases")? {
                vn.insert(
                    bound["vn_id"]
                        .as_str()
                        .context("patch release vn_id")?
                        .to_owned(),
                );
                release.insert(
                    bound["release_id"]
                        .as_str()
                        .context("patch release release_id")?
                        .to_owned(),
                );
            }
        }
    }
    Ok((vn, release))
}

pub fn vndb_titles(
    client: &Client,
    vn: &BTreeSet<String>,
    release: &BTreeSet<String>,
) -> Result<VndbTitles> {
    Ok(VndbTitles {
        schema: VNDB_SCHEMA,
        vn: vndb_query(client, "vn", vn)?,
        release: vndb_query(client, "release", release)?,
    })
}

#[derive(Serialize)]
pub struct VndbCoverage {
    schema: &'static str,
    fetched_at: String,
    /// Total visual novels recorded in VNDB (`GET /kana/stats` `vn`).
    total_vns: u64,
    /// Unique VNDB visual novels that have at least one release with an engine recorded.
    engine_vns: u64,
    /// Unique VNDB visual novels that have at least one release using a supported engine.
    supported_engine_vns: u64,
    /// VNDB releases with any engine recorded; the release share's denominator.
    engine_releases: u64,
    families: Vec<FamilyCoverage>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct FamilyCoverage {
    family: String,
    engines: Vec<String>,
    releases: u64,
}

#[derive(Deserialize)]
struct InventoryFamilies {
    cores: Vec<InventoryFamily>,
}

#[derive(Deserialize)]
struct InventoryFamily {
    family_name: String,
}

/// VNDB labels for the classified families, in inventory order.
/// The Windows Leaf releases in scope do not have a VNDB engine label.
fn family_engines(inventory: &str) -> Result<Vec<(String, &'static [&'static str])>> {
    let inventory: InventoryFamilies =
        toml::from_str(inventory).context("parsing build/cores.toml family names")?;
    let mut families: Vec<(String, &'static [&'static str])> = Vec::new();
    for core in inventory.cores {
        if core.family_name == "Leaf" {
            continue;
        }
        if families
            .iter()
            .any(|(family, _)| *family == core.family_name)
        {
            continue;
        }
        let Some((_, engines)) = VNDB_ENGINES
            .iter()
            .find(|(family, _)| *family == core.family_name)
        else {
            bail!(
                "engine family {:?} in build/cores.toml has no VNDB engine strings; add it to VNDB_ENGINES in xtask/src/external.rs",
                core.family_name
            );
        };
        families.push((core.family_name, engines));
    }
    ensure!(
        !families.is_empty(),
        "build/cores.toml lists no engine families"
    );
    Ok(families)
}

fn engine_filter(engines: &[&str]) -> Value {
    let filters: Vec<Value> = engines
        .iter()
        .map(|engine| json!(["engine", "=", engine]))
        .collect();
    if filters.len() == 1 {
        filters.into_iter().next().unwrap()
    } else {
        let mut or = vec![json!("or")];
        or.extend(filters);
        Value::Array(or)
    }
}

fn supported_engine_vn_filter(families: &[(String, &'static [&'static str])]) -> Value {
    let all_engines: Vec<&str> = families
        .iter()
        .flat_map(|(_, engines)| engines.iter().copied())
        .collect();
    json!(["release", "=", engine_filter(&all_engines)])
}

#[derive(Deserialize)]
struct VndbStats {
    vn: u64,
}

fn vndb_total_vns(client: &Client) -> Result<u64> {
    let response = client
        .get(format!("{VNDB_API}/stats"))
        .send()
        .context("querying VNDB /stats")?
        .error_for_status()
        .context("VNDB /stats request failed")?;
    let stats: VndbStats =
        serde_json::from_slice(&crate::snapshot::read_bounded(response, 64 * 1024)?)
            .context("VNDB /stats response has an unexpected shape")?;
    ensure!(stats.vn > 0, "VNDB /stats reported zero visual novels");
    Ok(stats.vn)
}

#[derive(Deserialize)]
struct VndbCount {
    count: u64,
    results: Vec<Value>,
}

fn vndb_count(client: &Client, endpoint: &str, filters: &Value) -> Result<u64> {
    let response = client
        .post(format!("{VNDB_API}/{endpoint}"))
        .json(&json!({ "filters": filters, "count": true, "results": 0 }))
        .send()
        .with_context(|| format!("querying VNDB /{endpoint} count for {filters}"))?
        .error_for_status()
        .with_context(|| format!("VNDB /{endpoint} count request failed for {filters}"))?;
    let page: VndbCount =
        serde_json::from_slice(&crate::snapshot::read_bounded(response, 64 * 1024)?).with_context(
            || format!("VNDB /{endpoint} count response for {filters} has an unexpected shape"),
        )?;
    ensure!(
        page.results.is_empty(),
        "VNDB /{endpoint} returned results for a count-only query ({filters})"
    );
    Ok(page.count)
}

/// VNDB release and work counts for every engine family in `build/cores.toml`,
/// alongside VNDB catalog totals.
pub fn vndb_coverage(client: &Client, inventory: &str) -> Result<VndbCoverage> {
    let total_vns = vndb_total_vns(client)?;
    let mut family_list = family_engines(inventory)?;
    // Count the shared System3.X label once. VNDB does not distinguish the
    // individual VM generations. Never extrapolate AI5WIN to all of AI5.
    for (family, engines) in [
        ("AliceSoft System 3.5–3.9", &["AliceSoft System3.X"][..]),
        ("AI5WIN", &["AI5WIN"][..]),
        ("Yuka System", &["Yuka System"][..]),
        ("AliceSoft System4.X", &["AliceSoft System4.X"][..]),
        ("NScripter / ONScripter", &["NScripter", "ONScripter"][..]),
    ] {
        family_list.push((family.to_owned(), engines));
    }
    let engine_vns = vndb_count(client, "vn", &json!(["release", "=", ["engine", "!=", ""]]))?;
    let supported_engine_vns = vndb_count(client, "vn", &supported_engine_vn_filter(&family_list))?;
    ensure!(
        supported_engine_vns > 0,
        "VNDB has no visual novel using any supported engine"
    );
    ensure!(
        supported_engine_vns <= engine_vns,
        "VNDB supported-engine works ({supported_engine_vns}) exceed works with an engine ({engine_vns})"
    );
    ensure!(
        engine_vns <= total_vns,
        "VNDB works with an engine ({engine_vns}) exceed total VNDB works ({total_vns})"
    );
    let engine_releases = vndb_count(client, "release", &json!(["engine", "!=", ""]))?;
    let mut families = Vec::new();
    for (family, engines) in family_list {
        let releases = vndb_count(client, "release", &engine_filter(engines))?;
        // A renamed or mistyped engine string matches nothing instead of failing the query.
        ensure!(
            releases > 0,
            "VNDB has no release with engine {engines:?} (family {family:?}); the engine string no longer matches VNDB"
        );
        families.push(FamilyCoverage {
            family,
            engines: engines.iter().map(|engine| (*engine).to_owned()).collect(),
            releases,
        });
    }
    let total: u64 = families.iter().map(|family| family.releases).sum();
    ensure!(
        total <= engine_releases,
        "VNDB family release counts ({total}) exceed releases with an engine ({engine_releases})"
    );
    Ok(VndbCoverage {
        schema: VNDB_COVERAGE_SCHEMA,
        fetched_at: fetch_time()?,
        total_vns,
        engine_vns,
        supported_engine_vns,
        engine_releases,
        families,
    })
}

fn fetch_time() -> Result<String> {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .context("system clock is before 1970")?
        .as_secs();
    let time = chrono::DateTime::<chrono::Utc>::from_timestamp(
        i64::try_from(seconds).context("system clock out of range")?,
        0,
    )
    .context("system clock out of range")?;
    Ok(time.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_newest_manager_without_mistaking_core_or_draft_for_it() {
        let release = |tag: &str, date: &str, draft: bool, asset: &str| {
            serde_json::from_value::<GhRelease>(json!({
                "tag_name": tag, "draft": draft, "prerelease": true,
                "published_at": date,
                "html_url": format!("https://github.com/Project-Shinkirou/ShinkiEMU/releases/tag/{tag}"),
                "assets": [{
                    "name": asset, "size": 1,
                    "browser_download_url": format!("{DOWNLOAD_PREFIX}{tag}/{asset}"),
                    "digest": null
                }]
            }))
            .unwrap()
        };
        let legacy = || {
            release(
                "manager-v0.1.0-beta.10",
                "2026-11-26T00:00:00Z",
                false,
                "shinki-emu-manager-manager-0.1.0-beta.10-windows-x86_64.zip",
            )
        };
        let web = || {
            release(
                "1.0.1",
                "2027-01-01T10:00:00Z",
                false,
                "ShinkiEMU-Manager-1.0.1-web.zip",
            )
        };
        assert!(select_manager_release(vec![web()]).unwrap().is_none());
        let web_only = release(
            "1.0.1",
            "2027-01-01T10:00:00Z",
            false,
            "ShinkiEMU-Web-Manager-1.0.1.zip",
        );
        let native = release(
            "1.0.0",
            "2027-01-01T09:00:00Z",
            false,
            "ShinkiEMU-Manager-1.0.0-windows-x86_64.zip",
        );
        let selected = select_manager_release(vec![web_only, web(), native, legacy()])
            .unwrap()
            .unwrap();
        assert_eq!(selected.tag, "1.0.0");
        assert_eq!(selected.assets.len(), 1);
        assert!(selected.assets[0].name.ends_with("-windows-x86_64.zip"));
        let version = select_manager_release(vec![legacy()]).unwrap().unwrap();
        assert_eq!(version.version, "0.1.0-beta.10");
        let result = select_manager_release(vec![
            legacy(),
            release(
                "0.1.0-beta.12",
                "2026-11-28T00:00:00Z",
                false,
                "ShinkiEMU-Manager-0.1.0-beta.12-macos-universal.dmg",
            ),
            release(
                "0.1.0-beta.13",
                "2026-11-29T00:00:00Z",
                false,
                "shinki-emu-core-0.1.0-beta.13-windows-x86_64.zip",
            ),
            release(
                "0.1.0-beta.14",
                "2026-11-30T00:00:00Z",
                true,
                "ShinkiEMU-Manager-0.1.0-beta.14-windows-x86_64.zip",
            ),
        ])
        .unwrap()
        .unwrap();
        assert_eq!(result.tag, "0.1.0-beta.12");
        assert_eq!(result.version, result.tag);
        assert!(result.assets[0].url.ends_with("-macos-universal.dmg"));
    }

    #[test]
    fn referenced_ids_cover_reports_and_patch_scopes() {
        let compatibility = json!({"entries": [{"vn_id": "v2", "release_id": "r3"}]});
        let patches = json!({"entries": [{"vn_ids": ["v2", "v5"], "release_ids": []}]});
        let (vn, release) = referenced_ids(&compatibility, &patches, None).unwrap();
        assert_eq!(vn.into_iter().collect::<Vec<_>>(), ["v2", "v5"]);
        assert_eq!(release.into_iter().collect::<Vec<_>>(), ["r3"]);
    }

    #[test]
    fn referenced_ids_add_patch_v2_release_bindings() {
        let compatibility = json!({"entries": []});
        let patches = json!({"entries": [{"vn_ids": ["v2"], "release_ids": []}]});
        let v2 = json!({"entries": [{"releases": [
            {"vn_id": "v2", "release_id": "r7"},
            {"vn_id": "v9", "release_id": "r8"}
        ]}]});
        let (vn, release) = referenced_ids(&compatibility, &patches, Some(&v2)).unwrap();
        assert_eq!(vn.into_iter().collect::<Vec<_>>(), ["v2", "v9"]);
        assert_eq!(release.into_iter().collect::<Vec<_>>(), ["r7", "r8"]);
    }

    #[test]
    fn referenced_ids_reject_malformed_entries() {
        let compatibility = json!({"entries": [{"vn_id": 7, "release_id": "r3"}]});
        assert!(referenced_ids(&compatibility, &json!({"entries": []}), None).is_err());
        let v2 = json!({"entries": [{"releases": [{"vn_id": "v1"}]}]});
        assert!(
            referenced_ids(&json!({"entries": []}), &json!({"entries": []}), Some(&v2)).is_err()
        );
    }

    #[test]
    fn family_engines_follow_inventory_order_once_per_family() {
        let inventory = r#"
            [[cores]]
            family_name = "Musica"
            [[cores]]
            family_name = "Ren’Py"
            [[cores]]
            family_name = "Musica"
        "#;
        let families = family_engines(inventory).unwrap();
        assert_eq!(
            families,
            [
                ("Musica".to_owned(), &["Musica"][..]),
                ("Ren’Py".to_owned(), &["Ren'Py"][..])
            ]
        );
    }

    #[test]
    fn maps_new_families_without_counting_cmvs_twice_or_guessing_leaf() {
        let families = family_engines(
            r#"
            [[cores]]
            family_name = "CMVS"
            [[cores]]
            family_name = "CMVS / CVNS"
            [[cores]]
            family_name = "Leaf"
            [[cores]]
            family_name = "ADV32"
            [[cores]]
            family_name = "Lucifen"
            [[cores]]
            family_name = "FlyingShine DSF"
            "#,
        )
        .unwrap();
        assert_eq!(
            families,
            [
                ("CMVS".into(), &["CMVS"][..]),
                ("CMVS / CVNS".into(), &["CVNS"][..]),
                ("ADV32".into(), &["adv32"][..]),
                ("Lucifen".into(), &["Lucifen"][..]),
                ("FlyingShine DSF".into(), &["FS"][..]),
            ]
        );
    }

    #[test]
    fn family_engines_reject_an_unmapped_family() {
        let error = family_engines("[[cores]]\nfamily_name = \"RealLive\"\n").unwrap_err();
        assert!(error.to_string().contains("RealLive"));
    }

    #[test]
    fn engine_filter_ors_several_strings() {
        assert_eq!(engine_filter(&["CMVS"]), json!(["engine", "=", "CMVS"]));
        assert_eq!(
            engine_filter(&["A", "B"]),
            json!(["or", ["engine", "=", "A"], ["engine", "=", "B"]])
        );
        assert_eq!(
            supported_engine_vn_filter(&[
                ("CMVS".into(), &["CMVS"][..]),
                ("FVP".into(), &["FVP"][..]),
            ]),
            json!([
                "release",
                "=",
                ["or", ["engine", "=", "CMVS"], ["engine", "=", "FVP"]]
            ])
        );
    }

    #[test]
    fn parse_vndb_cover_validates_host_dims_and_sensitivity() {
        let safe: VndbImage = serde_json::from_value(json!({
            "thumbnail": "https://t.vndb.org/cv.t/35/75835.jpg",
            "thumbnail_dims": [256, 384],
            "sexual": 0.33,
            "violence": 0.0
        }))
        .unwrap();
        assert_eq!(
            parse_vndb_cover(Some(safe)).unwrap(),
            Some(Cover {
                url: "https://t.vndb.org/cv.t/35/75835.jpg".into(),
                width: 256,
                height: 384,
                sensitive: false,
            })
        );
        let sensitive: VndbImage = serde_json::from_value(json!({
            "thumbnail": "https://t.vndb.org/cv.t/12/12345.jpg",
            "thumbnail_dims": [256, 360],
            "sexual": 1.2,
            "violence": 0.0
        }))
        .unwrap();
        assert!(
            parse_vndb_cover(Some(sensitive))
                .unwrap()
                .unwrap()
                .sensitive
        );
        let bad_host: VndbImage = serde_json::from_value(json!({
            "thumbnail": "https://example.org/evil.jpg",
            "thumbnail_dims": [256, 360],
            "sexual": 0.0,
            "violence": 0.0
        }))
        .unwrap();
        assert!(parse_vndb_cover(Some(bad_host)).is_err());
        assert_eq!(parse_vndb_cover(None).unwrap(), None);
    }
}
