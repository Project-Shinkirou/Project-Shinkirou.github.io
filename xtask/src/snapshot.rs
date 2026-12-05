use anyhow::{Context, Result, ensure};
use reqwest::{Url, blocking::Response};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, io::Read};

const MAX_FILE: u64 = 8 * 1024 * 1024;
const MAX_TOTAL: u64 = 64 * 1024 * 1024;
const MAX_FILES: usize = 4096;
const V1_CORE_CATALOG_SCHEMA: &str = "shinki.emu.cores.v1";
const V2_CORE_REPOSITORY_SCHEMA: &str = "shinki.emu.core_repository.v2";
const REQUIRED_SNAPSHOT_FILES: [&str; 3] = ["compatibility.json", "cores.json", "patches.json"];
const V2_FORBIDDEN_FILES: [&str; 2] = ["cores-v2.json", "cores-v3.json"];
// Mirrors ShinkiEMU's public metadata index contract without coupling the portal
// build tool to the emulator workspace or its native build dependencies.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Index {
    schema: String,
    generated_at_unix_ms: i64,
    source_commit: String,
    files: Vec<IndexedFile>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct IndexedFile {
    path: String,
    sha256: String,
    size: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DeployedSources {
    roukaku_commit: String,
    shinkiemu_commit: String,
    metadata_commit: String,
    manager_release_tag: Option<String>,
    generated_at: String,
    #[serde(default)]
    metadata_v2: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CoreCatalogEnvelope {
    schema: String,
    entries: Vec<serde_json::Value>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SnapshotKind {
    V1,
    V2,
}

impl SnapshotKind {
    fn label(self) -> &'static str {
        match self {
            Self::V1 => "v1",
            Self::V2 => "v2",
        }
    }

    fn cores_schema(self) -> &'static str {
        match self {
            Self::V1 => V1_CORE_CATALOG_SCHEMA,
            Self::V2 => V2_CORE_REPOSITORY_SCHEMA,
        }
    }
}

fn lowercase_hex(value: &str) -> bool {
    value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn is_commit(value: &str) -> bool {
    matches!(value.len(), 40 | 64) && lowercase_hex(value)
}

fn safe_path(path: &str) -> bool {
    !path.is_empty() && path.len() <= 256 && path != "index.json" && !path.contains("..")
        && path.split('/').all(|part| {
            !part.is_empty() && part != "."
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-' | b'+'))
        })
}

fn parse_index(bytes: &[u8]) -> Result<Index> {
    ensure!(bytes.len() as u64 <= MAX_FILE, "index exceeds 8 MiB");
    // Direct struct deserialization also rejects duplicate and unknown fields.
    let index: Index = serde_json::from_slice(bytes).context("decoding index.json")?;
    ensure!(index.schema == "shinki.emu.metadata.index.v1", "unknown index schema");
    ensure!(index.generated_at_unix_ms >= 0 && is_commit(&index.source_commit), "invalid index source identity");
    ensure!(index.files.len() <= MAX_FILES, "index exceeds 4096 files");
    let mut paths = BTreeSet::new();
    let mut total = 0;
    for file in &index.files {
        ensure!(safe_path(&file.path), "unsafe indexed path: {}", file.path);
        ensure!(file.sha256.len() == 64 && lowercase_hex(&file.sha256), "invalid sha256: {}", file.path);
        ensure!(file.size <= MAX_FILE, "indexed file exceeds 8 MiB: {}", file.path);
        total += file.size;
        ensure!(total <= MAX_TOTAL, "indexed files exceed 64 MiB");
        ensure!(paths.insert(file.path.to_ascii_lowercase()), "duplicate indexed path: {}", file.path);
    }
    Ok(index)
}

pub fn read_bounded(response: Response, limit: u64) -> Result<Vec<u8>> {
    if let Some(length) = response.content_length() {
        ensure!(length <= limit, "HTTP response exceeds byte limit {limit}");
    }
    read_limited(response, limit)
}

fn read_limited(reader: impl Read, limit: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(limit + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= limit, "response exceeds byte limit {limit}");
    Ok(bytes)
}

fn verify_file_stream(
    file: &IndexedFile,
    reader: impl Read,
    mut capture: Option<&mut Vec<u8>>,
) -> Result<()> {
    let mut reader = reader.take(file.size + 1);
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 16384];
    let mut size = 0;
    loop {
        let count = reader.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        size += count as u64;
        ensure!(size <= file.size, "size mismatch for {}", file.path);
        hasher.update(&buffer[..count]);
        if let Some(captured) = capture.as_deref_mut() {
            captured.extend_from_slice(&buffer[..count]);
        }
    }
    ensure!(
        size == file.size,
        "size mismatch for {}: {size} != {}",
        file.path,
        file.size
    );
    ensure!(
        hex::encode(hasher.finalize()) == file.sha256,
        "sha256 mismatch for {}",
        file.path
    );
    Ok(())
}

#[cfg(test)]
fn verify_files<R: Read>(
    index: &Index,
    mut fetch: impl FnMut(&IndexedFile) -> Result<R>,
) -> Result<()> {
    for file in &index.files {
        verify_file_stream(file, fetch(file)?, None)?;
    }
    Ok(())
}

fn parse_sources(bytes: &[u8]) -> Result<DeployedSources> {
    ensure!(
        bytes.len() as u64 <= MAX_FILE,
        "site-sources.json exceeds 8 MiB"
    );
    let sources: DeployedSources =
        serde_json::from_slice(bytes).context("decoding site-sources.json")?;
    ensure!(
        is_commit(&sources.roukaku_commit)
            && is_commit(&sources.shinkiemu_commit)
            && is_commit(&sources.metadata_commit)
            && !sources.generated_at.is_empty()
            && sources
                .manager_release_tag
                .as_deref()
                .is_none_or(|tag| !tag.is_empty()),
        "invalid site-sources.json fields"
    );
    Ok(sources)
}

fn verify_cores_envelope(kind: SnapshotKind, bytes: &[u8]) -> Result<()> {
    let catalog: CoreCatalogEnvelope = serde_json::from_slice(bytes)
        .with_context(|| format!("decoding {}/cores.json", kind.label()))?;
    ensure!(
        catalog.schema == kind.cores_schema(),
        "{}/cores.json schema mismatch: expected {}, got {}",
        kind.label(),
        kind.cores_schema(),
        catalog.schema
    );
    let _ = catalog.entries.len();
    Ok(())
}

fn verify_snapshot<R: Read>(
    kind: SnapshotKind,
    index_bytes: &[u8],
    expected_commit: &str,
    mut fetch: impl FnMut(&IndexedFile) -> Result<R>,
) -> Result<Index> {
    let index = parse_index(index_bytes)
        .with_context(|| format!("parsing {}/index.json", kind.label()))?;
    ensure!(
        index.source_commit == expected_commit,
        "{}/index.json source_commit {} does not match site-sources.json {}",
        kind.label(),
        index.source_commit,
        expected_commit
    );
    for required in REQUIRED_SNAPSHOT_FILES {
        ensure!(
            index.files.iter().any(|file| file.path == required),
            "{}/index.json is missing required file {required}",
            kind.label()
        );
    }
    if kind == SnapshotKind::V2 {
        for forbidden in V2_FORBIDDEN_FILES {
            ensure!(
                !index
                    .files
                    .iter()
                    .any(|file| file.path.eq_ignore_ascii_case(forbidden)),
                "v2/index.json must not index legacy file {forbidden}"
            );
        }
    }
    let mut cores_bytes = None;
    for file in &index.files {
        if file.path == "cores.json" {
            let mut captured = Vec::with_capacity(file.size as usize);
            verify_file_stream(file, fetch(file)?, Some(&mut captured))?;
            cores_bytes = Some(captured);
        } else {
            verify_file_stream(file, fetch(file)?, None)?;
        }
    }
    let cores_bytes = cores_bytes
        .with_context(|| format!("{}/index.json is missing cores.json", kind.label()))?;
    verify_cores_envelope(kind, &cores_bytes)?;
    Ok(index)
}

fn verify_site<R: Read>(
    require_v2: bool,
    mut fetch_bytes: impl FnMut(&str) -> Result<Vec<u8>>,
    mut fetch_stream: impl FnMut(&str, &IndexedFile) -> Result<R>,
) -> Result<(Index, Option<Index>)> {
    let sources = parse_sources(&fetch_bytes("site-sources.json")?)?;
    if require_v2 {
        ensure!(
            sources.metadata_v2,
            "deployed site-sources.json does not enable metadata_v2"
        );
    }
    let v1_index_bytes = fetch_bytes("v1/index.json")?;
    let v1_index = verify_snapshot(
        SnapshotKind::V1,
        &v1_index_bytes,
        &sources.metadata_commit,
        |file| fetch_stream("v1", file),
    )?;
    let v2_index = if sources.metadata_v2 {
        let v2_index_bytes = fetch_bytes("v2/index.json")?;
        Some(verify_snapshot(
            SnapshotKind::V2,
            &v2_index_bytes,
            &sources.metadata_commit,
            |file| fetch_stream("v2", file),
        )?)
    } else {
        None
    };
    Ok((v1_index, v2_index))
}

pub fn verify(base_url: &str, require_v2: bool) -> Result<()> {
    let base = Url::parse(base_url)?;
    ensure!(
        matches!(base.scheme(), "http" | "https")
            && base.host_str().is_some()
            && base.username().is_empty()
            && base.password().is_none()
            && base.query().is_none()
            && base.fragment().is_none(),
        "base URL must be an HTTP(S) site URL without credentials, query or fragment"
    );
    let data_root = Url::parse(&format!(
        "{}/data/shinkiemu/",
        base.as_str().trim_end_matches('/')
    ))?;
    let client = crate::site::http_client()?;
    let (v1_index, v2_index) = verify_site(
        require_v2,
        |relative| {
            let url = data_root.join(relative)?;
            let response = client
                .get(url.clone())
                .send()
                .with_context(|| format!("fetching {url}"))?
                .error_for_status()
                .with_context(|| format!("fetching {url}"))?;
            read_bounded(response, MAX_FILE)
        },
        |root, file| {
            let url = data_root.join(&format!("{root}/{}", file.path))?;
            let response = client
                .get(url.clone())
                .send()
                .with_context(|| format!("fetching {url}"))?
                .error_for_status()
                .with_context(|| format!("fetching {url}"))?;
            if let Some(length) = response.content_length() {
                ensure!(
                    length == file.size,
                    "size mismatch for {root}/{}: {length} != {}",
                    file.path,
                    file.size
                );
            }
            Ok(response)
        },
    )?;
    println!(
        "Verified {} deployed v1 metadata files from {}v1/",
        v1_index.files.len(),
        data_root
    );
    if let Some(v2_index) = v2_index {
        println!(
            "Verified {} deployed v2 metadata files from {}v2/",
            v2_index.files.len(),
            data_root
        );
    } else {
        println!(
            "Skipping v2 metadata verification: metadata_v2 is not enabled in {}site-sources.json",
            data_root
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::fs;

    fn index(files: Value) -> Value {
        json!({"schema":"shinki.emu.metadata.index.v1", "source_commit":"a".repeat(40), "generated_at_unix_ms":0, "files":files})
    }

    fn entry(path: &str, bytes: &[u8]) -> Value {
        json!({"path":path, "sha256":hex::encode(Sha256::digest(bytes)), "size":bytes.len()})
    }

    fn fixture(index: &Value, files: &[(&str, &[u8])]) -> Result<()> {
        let temp = tempfile::tempdir()?;
        fs::write(temp.path().join("index.json"), serde_json::to_vec(index)?)?;
        for (path, bytes) in files {
            let path = temp.path().join(path);
            fs::create_dir_all(path.parent().unwrap())?;
            fs::write(path, bytes)?;
        }
        let index = parse_index(&fs::read(temp.path().join("index.json"))?)?;
        verify_files(&index, |file| Ok(fs::File::open(temp.path().join(&file.path))?))
    }

    #[test]
    fn checks_every_file_including_nested_paths() {
        fixture(&index(json!([entry("one.json", b"one"), entry("nested/two.json", b"two")])),
            &[("one.json", b"one"), ("nested/two.json", b"two")]).unwrap();
        // A corrupt second file proves verification does not stop at the first.
        let error = fixture(&index(json!([entry("one.json", b"one"), entry("nested/two.json", b"two")])),
            &[("one.json", b"one"), ("nested/two.json", b"bad")]).unwrap_err();
        assert!(error.to_string().contains("sha256 mismatch"));
    }

    #[test]
    fn rejects_hash_and_size_mismatches_and_missing_files() {
        let error = fixture(&index(json!([entry("one.json", b"one")])), &[("one.json", b"bad")]).unwrap_err();
        assert!(error.to_string().contains("sha256 mismatch"));
        for actual in [&b"x"[..], &b"longer"[..]] {
            let error = fixture(&index(json!([entry("one.json", b"one")])), &[("one.json", actual)]).unwrap_err();
            assert!(error.to_string().contains("size mismatch"));
        }
        assert!(fixture(&index(json!([entry("missing.json", b"one")])), &[]).is_err());
    }

    #[test]
    fn rejects_unsafe_and_case_colliding_paths() {
        for path in ["../outside", "/absolute", "a/../../b", "a\\b", "a:b", "a%2fb", "a//b", ".", "index.json"] {
            let error = fixture(&index(json!([entry(path, b"one")])), &[]).unwrap_err();
            assert!(error.to_string().contains("unsafe indexed path"), "accepted {path}");
        }
        let error = fixture(&index(json!([entry("one.json", b"one"), entry("ONE.json", b"one")])), &[]).unwrap_err();
        assert!(error.to_string().contains("duplicate indexed path"));
    }

    #[test]
    fn rejects_file_total_and_count_limits() {
        let oversized = json!({"path":"huge.json", "sha256":"a".repeat(64), "size":MAX_FILE+1});
        assert!(fixture(&index(json!([oversized])), &[]).unwrap_err().to_string().contains("exceeds 8 MiB"));
        let files: Vec<_> = (0..9).map(|n| json!({"path":format!("{n}.json"), "sha256":"a".repeat(64), "size":MAX_FILE})).collect();
        assert!(fixture(&index(json!(files)), &[]).unwrap_err().to_string().contains("exceed 64 MiB"));
        let files: Vec<_> = (0..=MAX_FILES).map(|n| entry(&format!("{n}.json"), b"")).collect();
        assert!(fixture(&index(json!(files)), &[]).unwrap_err().to_string().contains("exceeds 4096 files"));
    }

    #[test]
    fn rejects_oversized_streams_even_when_index_claims_small_file() {
        let bytes = vec![0; MAX_FILE as usize + 1];
        let error = fixture(&index(json!([entry("huge.json", b"one")])), &[("huge.json", &bytes)]).unwrap_err();
        assert!(error.to_string().contains("size mismatch"));
        // The same bounded reader is used for HTTP bodies without Content-Length.
        assert!(read_limited(bytes.as_slice(), MAX_FILE).is_err());
        assert!(parse_index(&bytes).is_err());
    }

    #[test]
    fn rejects_duplicate_json_fields() {
        let bytes = br#"{"schema":"shinki.emu.metadata.index.v1","generated_at_unix_ms":0,"source_commit":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","files":[],"files":[]}"#;
        assert!(parse_index(bytes).is_err());
    }

    fn site_sources(commit: &str, metadata_v2: Option<bool>) -> Value {
        let mut map = serde_json::Map::from_iter([
            ("roukaku_commit".into(), json!("b".repeat(40))),
            ("shinkiemu_commit".into(), json!("c".repeat(40))),
            ("metadata_commit".into(), json!(commit)),
            ("manager_release_tag".into(), json!("0.1.0-beta.3")),
            ("generated_at".into(), json!("2026-10-24T00:00:00Z")),
        ]);
        if let Some(v2) = metadata_v2 {
            map.insert("metadata_v2".into(), json!(v2));
        }
        Value::Object(map)
    }

    fn write_snapshot_dir(
        dir: &std::path::Path,
        commit: &str,
        files: &[(&str, &[u8])],
    ) -> Result<()> {
        fs::create_dir_all(dir)?;
        let entries: Vec<Value> = files
            .iter()
            .map(|(path, bytes)| entry(path, bytes))
            .collect();
        let idx = json!({
            "schema": "shinki.emu.metadata.index.v1",
            "source_commit": commit,
            "generated_at_unix_ms": 0,
            "files": entries,
        });
        fs::write(dir.join("index.json"), serde_json::to_vec(&idx)?)?;
        for (path, bytes) in files {
            let target = dir.join(path);
            fs::create_dir_all(target.parent().unwrap())?;
            fs::write(target, bytes)?;
        }
        Ok(())
    }

    fn run_site_verify(root: &std::path::Path, require_v2: bool) -> Result<(Index, Option<Index>)> {
        verify_site(
            require_v2,
            |relative| Ok(fs::read(root.join(relative))?),
            |sub, file| Ok(fs::File::open(root.join(sub).join(&file.path))?),
        )
    }

    #[test]
    fn verifies_v1_and_v2_roots_including_empty_v2_cores() {
        let temp = tempfile::tempdir().unwrap();
        let commit = "a".repeat(40);
        fs::write(
            temp.path().join("site-sources.json"),
            serde_json::to_vec(&site_sources(&commit, Some(true))).unwrap(),
        )
        .unwrap();
        let compat = br#"{"schema":"shinki.emu.compatibility.v4","generated_at_unix_ms":0,"entries":[]}"#;
        let patches = br#"{"schema":"shinki.emu.patches.v1","entries":[]}"#;
        let v1_cores = br#"{"schema":"shinki.emu.cores.v1","entries":[]}"#;
        let v2_cores = br#"{"schema":"shinki.emu.core_repository.v2","entries":[]}"#;
        write_snapshot_dir(
            &temp.path().join("v1"),
            &commit,
            &[
                ("compatibility.json", compat),
                ("cores.json", v1_cores),
                ("patches.json", patches),
            ],
        )
        .unwrap();
        write_snapshot_dir(
            &temp.path().join("v2"),
            &commit,
            &[
                ("compatibility.json", compat),
                ("cores.json", v2_cores),
                ("patches.json", patches),
                ("patches/demo.luau", b"return {}"),
            ],
        )
        .unwrap();

        let (v1, v2) = run_site_verify(temp.path(), true).unwrap();
        assert_eq!(v1.files.len(), 3);
        assert_eq!(v2.unwrap().files.len(), 4);
    }

    #[test]
    fn skips_v2_when_not_enabled_unless_required() {
        let temp = tempfile::tempdir().unwrap();
        let commit = "a".repeat(40);
        let compat = br#"{"schema":"shinki.emu.compatibility.v4","generated_at_unix_ms":0,"entries":[]}"#;
        let patches = br#"{"schema":"shinki.emu.patches.v1","entries":[]}"#;
        let v1_cores = br#"{"schema":"shinki.emu.cores.v1","entries":[]}"#;
        write_snapshot_dir(
            &temp.path().join("v1"),
            &commit,
            &[
                ("compatibility.json", compat),
                ("cores.json", v1_cores),
                ("patches.json", patches),
            ],
        )
        .unwrap();

        for flag in [None, Some(false)] {
            fs::write(
                temp.path().join("site-sources.json"),
                serde_json::to_vec(&site_sources(&commit, flag)).unwrap(),
            )
            .unwrap();
            let (v1, v2) = run_site_verify(temp.path(), false).unwrap();
            assert_eq!(v1.files.len(), 3);
            assert!(v2.is_none());
            let err = run_site_verify(temp.path(), true).unwrap_err();
            assert!(err.to_string().contains("does not enable metadata_v2"));
        }
    }

    #[test]
    fn rejects_v2_schema_or_legacy_file_leaks_and_commit_mismatches() {
        let commit = "a".repeat(40);
        let other_commit = "d".repeat(40);
        let compat = br#"{"schema":"shinki.emu.compatibility.v4","generated_at_unix_ms":0,"entries":[]}"#;
        let patches = br#"{"schema":"shinki.emu.patches.v1","entries":[]}"#;
        let v1_cores = br#"{"schema":"shinki.emu.cores.v1","entries":[]}"#;
        let v2_cores = br#"{"schema":"shinki.emu.core_repository.v2","entries":[]}"#;

        let make_site = |v1_files: &[(&str, &[u8])], v2_commit: &str, v2_files: &[(&str, &[u8])]| {
            let temp = tempfile::tempdir().unwrap();
            fs::write(
                temp.path().join("site-sources.json"),
                serde_json::to_vec(&site_sources(&commit, Some(true))).unwrap(),
            )
            .unwrap();
            write_snapshot_dir(&temp.path().join("v1"), &commit, v1_files).unwrap();
            write_snapshot_dir(&temp.path().join("v2"), v2_commit, v2_files).unwrap();
            temp
        };

        let base_v1 = [
            ("compatibility.json", &compat[..]),
            ("cores.json", &v1_cores[..]),
            ("patches.json", &patches[..]),
        ];
        let base_v2 = [
            ("compatibility.json", &compat[..]),
            ("cores.json", &v2_cores[..]),
            ("patches.json", &patches[..]),
        ];

        // Legacy schema inside v2/cores.json is rejected.
        let temp = make_site(
            &base_v1,
            &commit,
            &[
                ("compatibility.json", compat),
                ("cores.json", br#"{"schema":"shinki.emu.cores.v2","entries":[]}"#),
                ("patches.json", patches),
            ],
        );
        assert!(
            run_site_verify(temp.path(), false)
                .unwrap_err()
                .to_string()
                .contains("v2/cores.json schema mismatch")
        );

        // v2 schema leaked into v1/cores.json is rejected.
        let temp = make_site(
            &[
                ("compatibility.json", compat),
                ("cores.json", v2_cores),
                ("patches.json", patches),
            ],
            &commit,
            &base_v2,
        );
        assert!(
            run_site_verify(temp.path(), false)
                .unwrap_err()
                .to_string()
                .contains("v1/cores.json schema mismatch")
        );

        // Legacy cores-v2.json or cores-v3.json inside v2/index.json is rejected.
        for legacy in ["cores-v2.json", "cores-v3.json"] {
            let temp = make_site(
                &base_v1,
                &commit,
                &[
                    ("compatibility.json", compat),
                    ("cores.json", v2_cores),
                    (legacy, b"{}"),
                    ("patches.json", patches),
                ],
            );
            assert!(
                run_site_verify(temp.path(), false)
                    .unwrap_err()
                    .to_string()
                    .contains("must not index legacy file")
            );
        }

        // Mismatched v2 commit is rejected.
        let temp = make_site(&base_v1, &other_commit, &base_v2);
        assert!(
            run_site_verify(temp.path(), false)
                .unwrap_err()
                .to_string()
                .contains("source_commit")
        );

        // Corrupt file bytes inside v2 are rejected even when v1 is clean.
        let temp = make_site(&base_v1, &commit, &base_v2);
        fs::write(temp.path().join("v2/cores.json"), b"corrupted").unwrap();
        assert!(run_site_verify(temp.path(), false).is_err());

        // Missing v2/index.json when metadata_v2 is true is rejected.
        let temp = make_site(&base_v1, &commit, &base_v2);
        fs::remove_file(temp.path().join("v2/index.json")).unwrap();
        assert!(run_site_verify(temp.path(), false).is_err());
    }
}
