use anyhow::{Context, Result, ensure};
use chrono::{DateTime, SecondsFormat, Utc};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};

pub fn http_client() -> Result<Client> {
    Ok(Client::builder()
        .user_agent("Project-Shinkirou-portal-xtask")
        .timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::none())
        .build()?)
}

#[derive(Serialize)]
struct Sources {
    roukaku_commit: String,
    shinkiemu_commit: String,
    metadata_commit: String,
    /// Latest published Manager release; part of the deployed record so the
    /// scheduled check redeploys when a release is published.
    manager_release_tag: Option<String>,
}

fn github_token() -> Option<String> {
    std::env::var("GITHUB_TOKEN").ok().filter(|s| !s.is_empty())
}

/// Bounded GET of `https://api.github.com/<path>`; non-success statuses are errors.
pub fn github_api(client: &Client, token: Option<&str>, path: &str) -> Result<Vec<u8>> {
    let mut request = client
        .get(format!("https://api.github.com/{path}"))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    let response = request
        .send()
        .with_context(|| format!("fetching {path}"))?
        .error_for_status()
        .with_context(|| format!("fetching {path}"))?;
    crate::snapshot::read_bounded(response, 1024 * 1024)
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Prepared {
    roukaku_docs_dir: PathBuf,
    shinkiemu_docs_dir: PathBuf,
    #[serde(default)]
    metadata_v2: bool,
}

#[derive(Serialize)]
struct SiteSources {
    #[serde(flatten)]
    commits: Sources,
    generated_at: String,
    metadata_v2: bool,
}

pub fn sources(out: &Path) -> Result<()> {
    let client = http_client()?;
    let token = github_token();
    let resolve = |repo: &str| -> Result<String> {
        #[derive(Deserialize)]
        struct GitRef {
            object: GitObject,
        }
        #[derive(Deserialize)]
        struct GitObject {
            sha: String,
            #[serde(rename = "type")]
            kind: String,
        }
        let bytes = github_api(
            &client,
            token.as_deref(),
            &format!("repos/Project-Shinkirou/{repo}/git/ref/heads/main"),
        )?;
        let reference: GitRef = serde_json::from_slice(&bytes)?;
        ensure!(
            reference.object.kind == "commit" && crate::snapshot::is_commit(&reference.object.sha),
            "invalid GitHub commit for {repo}"
        );
        Ok(reference.object.sha)
    };
    write_json(
        out,
        &Sources {
            roukaku_commit: resolve("RoukakuEngine")?,
            shinkiemu_commit: resolve("ShinkiEMU")?,
            metadata_commit: resolve("shinki-metadata")?,
            manager_release_tag: crate::external::latest_manager_release(
                &client,
                token.as_deref(),
            )?
            .map(|release| release.tag),
        },
    )
}

fn git(dir: &Path, args: &[&str]) -> Result<String> {
    let result = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .output()
        .with_context(|| format!("running git in {}", dir.display()))?;
    ensure!(
        result.status.success(),
        "git failed in {}: {}",
        dir.display(),
        String::from_utf8_lossy(&result.stderr)
    );
    Ok(String::from_utf8(result.stdout)?.trim().into())
}

fn revision(dir: &Path) -> Result<(String, i64)> {
    let commit = git(dir, &["rev-parse", "HEAD"])?;
    ensure!(
        crate::snapshot::is_commit(&commit),
        "invalid checkout revision"
    );
    let timestamp = git(dir, &["show", "-s", "--format=%ct", "HEAD"])?.parse()?;
    Ok((commit, timestamp))
}

fn write_json(path: &Path, value: &impl Serialize) -> Result<()> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)?;
    }
    let mut file = fs::File::create(path)?;
    serde_json::to_writer_pretty(&mut file, value)?;
    file.write_all(b"\n")?;
    Ok(())
}

fn new_directory(out: &Path) -> Result<PathBuf> {
    if let Some(parent) = out.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)?;
    }
    fs::create_dir(out)
        .with_context(|| format!("output directory must be new: {}", out.display()))?;
    Ok(dunce::canonicalize(out)?)
}

fn metadata_help_supports_build_runtime(help_stdout: &str) -> Result<bool> {
    let mut commands = BTreeSet::new();
    let mut in_commands = false;
    for line in help_stdout.lines() {
        let trimmed = line.trim();
        if trimmed == "Commands:" {
            in_commands = true;
            continue;
        }
        if !in_commands {
            continue;
        }
        if trimmed.is_empty() || !line.starts_with(char::is_whitespace) {
            in_commands = false;
            continue;
        }
        // Clap prints subcommands at two-space indent; wrapped descriptions indent further.
        if let Some(rest) = line.strip_prefix("  ")
            && !rest.starts_with(char::is_whitespace)
            && let Some(name) = rest.split_whitespace().next()
        {
            commands.insert(name);
        }
    }
    ensure!(
        commands.contains("build"),
        "unexpected `cargo xtask metadata --help` output: missing `build` subcommand"
    );
    Ok(commands.contains("build-runtime"))
}

fn prepare_runtime_snapshot(
    data_v2: &Path,
    mut metadata_help: impl FnMut() -> Result<String>,
    mut run_build_runtime: impl FnMut(&Path) -> Result<()>,
) -> Result<bool> {
    let help = metadata_help()?;
    if !metadata_help_supports_build_runtime(&help)? {
        return Ok(false);
    }
    run_build_runtime(data_v2)?;
    ensure!(
        data_v2.join("index.json").is_file(),
        "ShinkiEMU metadata build-runtime did not produce index.json"
    );
    Ok(true)
}

// These titles are absent from the legacy snapshot. Read only the keyed IDs;
// the catalog verifier checks the report contents against the release.
fn add_v3_titles(
    metadata: &Path,
    vn: &mut BTreeSet<String>,
    releases: &mut BTreeSet<String>,
) -> Result<()> {
    let root = metadata.join("compatibility/catalog-v3");
    if !root.try_exists()? {
        return Ok(());
    }
    for work in fs::read_dir(root)? {
        let work = work?;
        ensure!(work.file_type()?.is_dir(), "expected a VN directory");
        vn.insert(
            work.file_name()
                .into_string()
                .map_err(|_| anyhow::anyhow!("invalid VN ID"))?,
        );
        for release in fs::read_dir(work.path())? {
            let release = release?;
            ensure!(
                release.file_type()?.is_dir(),
                "expected a release directory"
            );
            releases.insert(
                release
                    .file_name()
                    .into_string()
                    .map_err(|_| anyhow::anyhow!("invalid release ID"))?,
            );
        }
    }
    Ok(())
}

pub fn prepare(roukaku: &Path, shinkiemu: &Path, metadata: &Path, out: &Path) -> Result<()> {
    // Claim the destination before starting any subprocess; never touch existing output.
    let out = new_directory(out)?;
    let result = (|| -> Result<()> {
        let roukaku = dunce::canonicalize(roukaku).context("opening RoukakuEngine checkout")?;
        let shinkiemu = dunce::canonicalize(shinkiemu).context("opening ShinkiEMU checkout")?;
        let metadata = dunce::canonicalize(metadata).context("opening shinki-metadata checkout")?;
        let (roukaku_commit, roukaku_time) = revision(&roukaku)?;
        let (shinkiemu_commit, shinkiemu_time) = revision(&shinkiemu)?;
        let (metadata_commit, metadata_time) = revision(&metadata)?;
        let roukaku_docs_dir = dunce::canonicalize(roukaku.join("docs"))?;
        let shinkiemu_docs_dir = dunce::canonicalize(shinkiemu.join("docs"))?;
        ensure!(
            roukaku_docs_dir.is_dir() && shinkiemu_docs_dir.is_dir(),
            "product docs must be directories"
        );
        let generated_at = DateTime::<Utc>::from_timestamp(
            roukaku_time.max(shinkiemu_time).max(metadata_time),
            0,
        )
        .context("invalid source commit time")?
        .to_rfc3339_opts(SecondsFormat::Secs, true);
        let data = out.join("data");
        let metadata_target = std::env::var_os("CARGO_TARGET_DIR")
            .map(|dir| PathBuf::from(dir).join("metadata"))
            .unwrap_or_else(|| shinkiemu.join(".work/target/site-metadata"));
        run(
            Command::new("cargo")
                .current_dir(&shinkiemu)
                .args(["xtask", "metadata", "build", "--root"])
                .arg(&metadata)
                .arg("--out")
                .arg(&data)
                // The product checkout's xtask alias runs Cargo with --locked.
                .env("CARGO_TARGET_DIR", &metadata_target),
            "ShinkiEMU metadata build",
        )?;
        let data_v2 = out.join("data-v2");
        let metadata_v2 = prepare_runtime_snapshot(
            &data_v2,
            || {
                let output = Command::new("cargo")
                    .current_dir(&shinkiemu)
                    .args(["xtask", "metadata", "--help"])
                    .env("CARGO_TARGET_DIR", &metadata_target)
                    .output()
                    .context("starting ShinkiEMU metadata --help")?;
                ensure!(
                    output.status.success(),
                    "ShinkiEMU metadata --help failed with {}: {}",
                    output.status,
                    String::from_utf8_lossy(&output.stderr)
                );
                String::from_utf8(output.stdout)
                    .context("decoding ShinkiEMU metadata --help output")
            },
            |dest| {
                run(
                    Command::new("cargo")
                        .current_dir(&shinkiemu)
                        .args(["xtask", "metadata", "build-runtime", "--root"])
                        .arg(&metadata)
                        .arg("--out")
                        .arg(dest)
                        .env("CARGO_TARGET_DIR", &metadata_target),
                    "ShinkiEMU metadata build-runtime",
                )
            },
        )?;
        for (source, destination) in [
            ("cores.toml", "build-cores.toml"),
            ("targets.toml", "build-targets.toml"),
        ] {
            fs::copy(shinkiemu.join("build").join(source), data.join(destination))?;
        }
        let engine_families = shinkiemu.join("build/engine-families.toml");
        if engine_families.is_file() {
            fs::copy(&engine_families, data.join("build-engine-families.toml"))?;
        }
        let client = http_client()?;
        let token = github_token();
        let inventory = fs::read_to_string(data.join("build-cores.toml"))
            .context("reading build/cores.toml")?;
        let producers = fs::read_to_string(shinkiemu.join("build/core-producers.toml"))
            .context("reading build/core-producers.toml")?;
        // The newest catalog the snapshot publishes; v3 is indexed only when it
        // carries owner-repository releases.
        let catalog = ["cores-v3.json", "cores-v2.json", "cores.json"]
            .into_iter()
            .map(|name| data.join(name))
            .find(|path| path.is_file())
            .context("metadata snapshot has no core catalog")?;
        let catalog =
            fs::read(&catalog).with_context(|| format!("reading {}", catalog.display()))?;
        let runtime_catalog = metadata_v2
            .then(|| {
                let path = data_v2.join("cores.json");
                fs::read(&path).with_context(|| format!("reading {}", path.display()))
            })
            .transpose()?;
        write_json(
            &data.join("core-versions.json"),
            &crate::versions::core_versions(
                &inventory,
                &producers,
                &catalog,
                runtime_catalog.as_deref(),
                &mut |repo, tag| crate::versions::tag_commit(&client, token.as_deref(), repo, tag),
            )?,
        )?;
        let release = crate::external::latest_manager_release(&client, token.as_deref())?;
        let manager_release_tag = release.as_ref().map(|release| release.tag.clone());
        write_json(
            &data.join("manager-release.json"),
            &crate::external::manager_release_file(release),
        )?;
        let read = |name: &str| -> Result<serde_json::Value> {
            Ok(serde_json::from_slice(
                &fs::read(data.join(name)).with_context(|| format!("reading {name}"))?,
            )?)
        };
        // compatibility-v5.json and patches-v2.json are additive; older snapshots only have v4/v1.
        let compatibility_file = if data.join("compatibility-v5.json").is_file() {
            "compatibility-v5.json"
        } else {
            "compatibility.json"
        };
        let patches_v2 = data
            .join("patches-v2.json")
            .is_file()
            .then(|| read("patches-v2.json"))
            .transpose()?;
        let (mut vn_ids, mut release_ids) = crate::external::referenced_ids(
            &read(compatibility_file)?,
            &read("patches.json")?,
            patches_v2.as_ref(),
        )?;
        add_v3_titles(&metadata, &mut vn_ids, &mut release_ids)?;
        write_json(
            &data.join("vndb.json"),
            &crate::external::vndb_titles(&client, &vn_ids, &release_ids)?,
        )?;
        write_json(
            &data.join("vndb-coverage.json"),
            &crate::external::vndb_coverage(&client, &inventory)?,
        )?;
        write_json(
            &data.join("site-sources.json"),
            &SiteSources {
                commits: Sources {
                    roukaku_commit: roukaku_commit.clone(),
                    shinkiemu_commit: shinkiemu_commit.clone(),
                    metadata_commit: metadata_commit.clone(),
                    manager_release_tag,
                },
                generated_at,
                metadata_v2,
            },
        )?;
        ensure!(
            revision(&roukaku)?.0 == roukaku_commit
                && revision(&shinkiemu)?.0 == shinkiemu_commit
                && revision(&metadata)?.0 == metadata_commit,
            "checkout revisions changed during preparation"
        );
        let prepared = Prepared {
            roukaku_docs_dir,
            shinkiemu_docs_dir,
            metadata_v2,
        };
        write_json(&out.join("prepared.json"), &prepared)?;
        println!("Prepared site inputs: {}", out.display());
        Ok(())
    })();
    if result.is_err() {
        fs::remove_dir_all(&out)
            .with_context(|| format!("cleaning failed preparation {}", out.display()))?;
    }
    result
}

fn run(command: &mut Command, label: &str) -> Result<()> {
    let status = command
        .status()
        .with_context(|| format!("starting {label}"))?;
    ensure!(status.success(), "{label} failed with {status}");
    Ok(())
}

pub fn npm(root: &Path, prepared: Option<&Path>, dev: Option<(&str, u16)>) -> Result<()> {
    let inputs = prepared
        .map(|dir| -> Result<(PathBuf, Prepared)> {
            let dir = dunce::canonicalize(dir).context("opening prepared inputs")?;
            let mut inputs: Prepared =
                serde_json::from_slice(&fs::read(dir.join("prepared.json"))?)?;
            // Node's path resolution needs ordinary Windows paths, not verbatim prefixes.
            inputs.roukaku_docs_dir = dunce::canonicalize(&inputs.roukaku_docs_dir)?;
            inputs.shinkiemu_docs_dir = dunce::canonicalize(&inputs.shinkiemu_docs_dir)?;
            ensure!(
                dir.join("data/index.json").is_file(),
                "prepared snapshot is missing index.json"
            );
            if inputs.metadata_v2 {
                ensure!(
                    dir.join("data-v2/index.json").is_file(),
                    "prepared v2 snapshot is missing index.json"
                );
            } else {
                ensure!(
                    !dir.join("data-v2").exists(),
                    "prepared directory has unexpected data-v2 without metadata_v2 enabled"
                );
            }
            Ok((dir, inputs))
        })
        .transpose()?;
    let executable = if cfg!(windows) { "npm.cmd" } else { "npm" };
    let configure = || {
        let mut cmd = Command::new(executable);
        cmd.current_dir(root);
        for key in [
            "SITE_PRODUCTION",
            "SHINKI_DATA_DIR",
            "SHINKI_DATA_V2_DIR",
            "SHINKI_DATA_V3_DIR",
            "ROUKAKU_DOCS_DIR",
            "SHINKIEMU_DOCS_DIR",
        ] {
            cmd.env_remove(key);
        }
        if let Some((dir, inputs)) = &inputs {
            cmd.env("SITE_PRODUCTION", "1")
                .env("SHINKI_DATA_DIR", dir.join("data"))
                .env("ROUKAKU_DOCS_DIR", &inputs.roukaku_docs_dir)
                .env("SHINKIEMU_DOCS_DIR", &inputs.shinkiemu_docs_dir);
            if inputs.metadata_v2 {
                cmd.env("SHINKI_DATA_V2_DIR", dir.join("data-v2"));
                if dir.join("data-v3/index.json").is_file() {
                    cmd.env("SHINKI_DATA_V3_DIR", dir.join("data-v3"));
                }
            }
        }
        cmd
    };
    run(configure().arg("ci"), "npm ci")?;
    let mut command = configure();
    if let Some((host, port)) = dev {
        ensure!(port != 0, "dev port must be nonzero");
        command.args([
            "run",
            "dev",
            "--",
            "--host",
            host,
            "--port",
            &port.to_string(),
        ]);
    } else if inputs.is_some() && std::env::var("PORTAL_FAST_BUILD").as_deref() == Ok("true") {
        command.args(["run", "build:deploy"]);
    } else {
        command.args(["run", "build"]);
    }
    run(
        &mut command,
        if dev.is_some() {
            "site dev server"
        } else {
            "site build"
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn v3_only_titles_extend_legacy_references() {
        let temp = tempfile::tempdir().unwrap();
        let mut vn = BTreeSet::from(["v1".to_owned()]);
        let mut releases = BTreeSet::new();
        add_v3_titles(temp.path(), &mut vn, &mut releases).unwrap();
        fs::create_dir_all(temp.path().join("compatibility/catalog-v3/v2/r3")).unwrap();
        add_v3_titles(temp.path(), &mut vn, &mut releases).unwrap();
        assert_eq!(vn, BTreeSet::from(["v1".to_owned(), "v2".to_owned()]));
        assert_eq!(releases, BTreeSet::from(["r3".to_owned()]));
    }

    #[test]
    fn prepare_preserves_existing_output_before_running_tools() {
        let temp = tempfile::tempdir().unwrap();
        let out = temp.path().join("existing");
        fs::create_dir(&out).unwrap();
        fs::write(out.join("keep"), b"original").unwrap();
        assert!(
            prepare(
                Path::new("missing-roukaku"),
                Path::new("missing-shinkiemu"),
                Path::new("missing-metadata"),
                &out
            )
            .is_err()
        );
        assert_eq!(fs::read(out.join("keep")).unwrap(), b"original");
        assert_eq!(fs::read_dir(out).unwrap().count(), 1);
    }

    #[test]
    fn failed_prepare_removes_only_its_new_output() {
        let temp = tempfile::tempdir().unwrap();
        let out = temp.path().join("new");
        assert!(
            prepare(
                &temp.path().join("missing"),
                temp.path(),
                temp.path(),
                &out
            )
            .is_err()
        );
        assert!(!out.exists());
        assert!(temp.path().exists());
    }

    #[test]
    fn metadata_help_detects_build_runtime_and_rejects_unexpected_output() {
        let legacy_help = "\
Usage: cargo xtask metadata <COMMAND>

Commands:
  schema
  validate
  build
  resolve-core  Resolve an installable published core
                  build-runtime is only mentioned in wrapped help text
  intake
";
        assert!(!metadata_help_supports_build_runtime(legacy_help).unwrap());

        let runtime_help = "\
Usage: cargo xtask metadata <COMMAND>

Commands:
  schema
  validate
  build
  build-runtime  Build the v2 runtime feed, without publishing legacy core packages
  resolve-core
  intake
";
        assert!(metadata_help_supports_build_runtime(runtime_help).unwrap());

        assert!(metadata_help_supports_build_runtime("Usage: cargo xtask metadata").is_err());
    }

    #[test]
    fn prepare_runtime_snapshot_enables_v2_only_when_supported_and_never_swallows_failures() {
        let temp = tempfile::tempdir().unwrap();
        let legacy_help = "Usage: cargo xtask metadata <COMMAND>\n\nCommands:\n  build\n";
        let runtime_help =
            "Usage: cargo xtask metadata <COMMAND>\n\nCommands:\n  build\n  build-runtime\n";

        // Unsupported checkout: skips without invoking build-runtime.
        let mut called = false;
        let enabled = prepare_runtime_snapshot(
            &temp.path().join("skip"),
            || Ok(legacy_help.into()),
            |_| {
                called = true;
                Ok(())
            },
        )
        .unwrap();
        assert!(!enabled);
        assert!(!called);

        // Supported checkout: runs build-runtime and requires index.json.
        let enabled = prepare_runtime_snapshot(
            &temp.path().join("ok"),
            || Ok(runtime_help.into()),
            |dest| {
                fs::create_dir(dest)?;
                fs::write(dest.join("index.json"), b"{}")?;
                Ok(())
            },
        )
        .unwrap();
        assert!(enabled);

        // Supported checkout failure: error propagates instead of disabling v2.
        let err = prepare_runtime_snapshot(
            &temp.path().join("fail"),
            || Ok(runtime_help.into()),
            |_| anyhow::bail!("build-runtime failed"),
        )
        .unwrap_err();
        assert!(err.to_string().contains("build-runtime failed"));

        // Broken --help probe: error propagates instead of disabling v2.
        let err = prepare_runtime_snapshot(
            &temp.path().join("bad-help"),
            || anyhow::bail!("metadata --help failed"),
            |_| Ok(()),
        )
        .unwrap_err();
        assert!(err.to_string().contains("metadata --help failed"));

        // Supported checkout that produces no index.json is rejected.
        let err = prepare_runtime_snapshot(
            &temp.path().join("empty"),
            || Ok(runtime_help.into()),
            |dest| {
                fs::create_dir(dest)?;
                Ok(())
            },
        )
        .unwrap_err();
        assert!(err.to_string().contains("did not produce index.json"));
    }
}
