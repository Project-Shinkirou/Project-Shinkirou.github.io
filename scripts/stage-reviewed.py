"""Stage reviewed v3 records. Only Web ZIPs are served by Pages."""
from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from urllib.parse import quote


def main(root, corekit, output):
    scripts = root / ".github/scripts"
    sys.path[:0] = [str(scripts), str(corekit / "tools/core-ci")]
    import catalog_v3
    from stage_core import MAX_ARCHIVE, MAX_MANIFEST, PLATFORMS, WEB_TARGETS
    from core_runtime import SCHEMA_V2

    spec = spec_from_file_location("refresh", scripts / "refresh-core-catalog.py")
    refresh = module_from_spec(spec)
    spec.loader.exec_module(refresh)
    refresh.PLATFORMS = PLATFORMS
    refresh.MAX_ARCHIVE = MAX_ARCHIVE
    refresh.MAX_MANIFEST = MAX_MANIFEST
    refresh.SCHEMA_V2 = SCHEMA_V2
    pins = refresh.read_json(scripts / "early-releases.json")
    groups = {}
    for path in (root / "engines/catalog-v3").glob("*/*/*.json"):
        row = json.loads(path.read_bytes())
        key = row["plugin_id"], row["repo"], row["release_tag"]
        groups.setdefault(key, []).append(row)

    def check(key):
        plugin, assigned, tag = key
        repo = assigned.removeprefix(refresh.GITHUB)
        if not (refresh.REPO.fullmatch(repo) and assigned == refresh.GITHUB + repo
                and refresh.safe_component(tag)):
            raise ValueError(f"Invalid catalog source {key}")
        if pins.get(plugin, {}).get("tag") == tag:
            return refresh.public_v3(root, plugin, assigned, tag, output / "assets")
        release = refresh.github(f"repos/{repo}/releases/tags/{quote(tag, safe='')}")
        if release["tag_name"] != tag or not refresh.stable_v3(plugin, release):
            raise ValueError(f"Unpublished release {key}")
        rows = groups[key]
        web = next((r["runtime"]["target"] for r in rows if r["platform"] == "web-wasm32"), None)
        assets = refresh.assets_for(release, repo, plugin, web)
        expected = {r["platform"]: (r["runtime"]["target"], r["version"], r["url"],
                                     r["size"], r["sha256"]) for r in rows}
        if len(expected) != len(rows) or expected != {
                k: (target, version, url, size, digest)
                for k, (target, version, _, url, size, digest) in assets.items()}:
            raise ValueError(f"Release assets changed for {key}")
        return rows

    commit = subprocess.check_output(["git", "-C", root, "rev-parse", "HEAD"], text=True).strip()
    with ThreadPoolExecutor(4) as pool:
        checked = {key: pool.submit(check, key) for key in groups}
        catalog_v3.stage(root, output, commit, PLATFORMS | WEB_TARGETS,
                         lambda *key: checked[key].result())
        mirrors = {r["sha256"]: r for rows in groups.values() for r in rows
                   if r["platform"] == "web-wasm32" and pins.get(r["plugin_id"], {}).get("tag") != r["release_tag"]}
        (output / "assets").mkdir(exist_ok=True)
        list(pool.map(lambda row: download(output, row), mirrors.values()))


def download(output, row):
    dest = output / "assets" / (row["sha256"] + ".zip")
    subprocess.run(["curl", "--proto", "=https", "-fsSL", "--retry", "3",
                    "--max-time", "180", "--max-filesize", str(row["size"]),
                    "-o", dest, row["url"]], check=True)
    with dest.open("rb") as stream:
        if dest.stat().st_size != row["size"] or hashlib.file_digest(stream, "sha256").hexdigest() != row["sha256"]:
            raise ValueError(f"Invalid Web mirror {dest}")


if __name__ == "__main__":
    main(*map(Path, sys.argv[1:]))
