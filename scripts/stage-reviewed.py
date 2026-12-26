"""Stage reviewed v3 records. Only Web ZIPs are served by Pages."""
from concurrent.futures import ThreadPoolExecutor
from importlib.util import module_from_spec, spec_from_file_location
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from urllib.parse import quote


def check_runtime_sources(refresh, repo, tag, rows, release, assembly, signed_platforms, current_tag):
    """The fast staging path also binds logical implementations to the tagged producer."""
    web = next((r for r in rows if r["platform"] == "web-wasm32"), None)
    if not web or not any(len(r["runtime"]["implementations"]) > 1 or
                          r["runtime"]["implementations"] != web["runtime"]["implementations"]
                          for r in rows):
        return
    commit = refresh.tagged_commit(repo, tag)
    source = refresh.github(f"repos/{repo}/contents/.shinki/runtime.json?ref={commit}")
    from stage_core import MAX_MANIFEST, decode_json
    raw = base64.b64decode(source["content"])
    if not 0 < len(raw) <= MAX_MANIFEST:
        raise ValueError(f"{repo}/{tag}: invalid native runtime descriptor size")
    native = decode_json(raw)
    browser = refresh.web_runtime_source(repo, commit, native)
    for row in rows:
        target = row["runtime"]["target"]
        spec = browser if row is web else native
        if row["runtime"] != refresh.runtime_for_target(spec, target):
            raise ValueError(f"{repo}/{tag}: runtime differs from tagged source for {target}")
        if "identity" in row and row["identity"]["adapter"]["commit"] != commit:
            raise ValueError(f"{repo}/{tag}: adapter commit differs from tag")
    # A previous release may stay downloadable. Its signed inputs are not
    # the current assembly pin and must not replace the active package.
    if browser == native or tag != current_tag:
        return

    # Signed host ZIPs are not standalone catalog rows. Keep them on the same
    # producer release and compare their own asset digests with the assembly pins.
    plugin = web["plugin_id"]
    pin = assembly.get(plugin)
    slug = plugin.lower().replace(".", "-").replace("_", "-")
    suffixes = tuple(f"-{platform}.zip" for platform in signed_platforms)
    signed = [a for a in release["assets"] if a["name"].startswith(f"shinki-emu-core-{slug}-")
              and a["name"].endswith(suffixes)]
    expected = [] if pin is None else [a for a in pin["assets"] if a["name"].endswith(suffixes)]
    if (pin and (pin["repo"] != web["repo"] or pin["tag"] != tag)) or any(
            a.get("tag", tag) != tag for a in expected):
        raise ValueError(f"{repo}/{tag}: signed input ownership mismatch")
    if (len(signed) != len(expected) or len({a["name"] for a in signed}) != len(signed)
            or any(a["state"] != "uploaded" or not a["name"].startswith(
                f"shinki-emu-core-{slug}-{web['version']}-") for a in signed)
            or {(a["name"], a["digest"]) for a in signed} !=
               {(a["name"], a["digest"]) for a in expected}):
        raise ValueError(f"{repo}/{tag}: signed inputs differ from the reviewed release")


def main(root, corekit, output):
    scripts = root / ".github/scripts"
    sys.path[:0] = [str(scripts), str(corekit / "tools/core-ci")]
    import catalog_v3
    from stage_core import MAX_ARCHIVE, MAX_MANIFEST, PLATFORMS, WEB_TARGETS, SIGNED_RELEASE_PLATFORMS
    from core_runtime import SCHEMA_V2

    spec = spec_from_file_location("refresh", scripts / "refresh-core-catalog.py")
    refresh = module_from_spec(spec)
    spec.loader.exec_module(refresh)
    refresh.PLATFORMS = PLATFORMS
    refresh.MAX_ARCHIVE = MAX_ARCHIVE
    refresh.MAX_MANIFEST = MAX_MANIFEST
    refresh.SCHEMA_V2 = SCHEMA_V2
    pins = refresh.read_json(scripts / "early-releases.json")
    inventory = Path(__file__).resolve().parents[1] / "build"
    assembly = refresh.read_json(inventory / "assembly-producers.json")
    browser = refresh.read_json(inventory / "web-producers.json")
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
        check_runtime_sources(refresh, repo, tag, rows, release, assembly,
                              SIGNED_RELEASE_PLATFORMS.values(), browser.get(plugin, {}).get("tag"))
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
