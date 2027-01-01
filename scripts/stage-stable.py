"""Stage the stable release after the archived Web cut has verified the v3 core set."""
import json
import re
from pathlib import Path
import runpy
import tempfile
from urllib.request import Request
from zipfile import ZipFile

api = runpy.run_path(str(Path(__file__).with_name("stage-manager.py")))
require, github, sha = (api[k] for k in ("require", "github_open", "sha"))
base = "https://api.github.com/repos/Project-Shinkirou/ShinkiEMU"


def read(url):
    with github(url, timeout=30) as response:
        return json.load(response)


def accepts(pin, variant):
    if variant == "browser":
        return True
    return (variant == "browser-portable-v1"
            and pin.get("web_profile") == variant
            and re.fullmatch(r"[0-9]+[.][0-9]+[.][0-9]+", pin["tag"]) is not None
            and tuple(map(int, pin["tag"].split("."))) >= (0, 7, 0))


def check_mirror(mirror, row, proof):
    require(mirror.stat().st_size == row["size"] and sha(mirror.read_bytes()) == row["sha256"],
            "wrong Web mirror")
    with ZipFile(mirror) as package:
        require(package.namelist().count("core.json") == 1 and
                package.getinfo("core.json").file_size <= 1024 * 1024, "invalid Web manifest")
        manifest = json.loads(package.read("core.json"))
        require(all(manifest.get(k) == row.get(k) for k in
                    ("plugin_id", "version", "abi", "runtime", "identity")),
                "Web mirror descriptor differs from catalog")
        if proof and proof["sha256"] == row["sha256"] and "web_implementations" in proof:
            require(package.namelist().count("web.json") == 1 and
                    package.getinfo("web.json").file_size <= 1024 * 1024, "invalid Web descriptor")
            descriptor = json.loads(package.read("web.json"))
            require(manifest["runtime"]["implementations"] == proof["web_implementations"]
                    == descriptor.get("implementations") and
                    descriptor["plugin_id"] == manifest["plugin_id"] and
                    descriptor["target"] == manifest["runtime"]["target"] and
                    manifest["identity"]["adapter"]["commit"] == proof["commit"],
                    "Web mirror differs from reviewed implementations")


def web_archive(pin, native_tag):
    tag = pin["tag"]
    require(re.fullmatch(r"[0-9]+[.][0-9]+[.][0-9]+", tag), "invalid stable Web tag")
    require(native_tag == pin.get("native_tag", tag), "review the current native Manager release")
    if "native_tag" in pin:
        require(re.fullmatch(r"[0-9]+[.][0-9]+[.][0-9]+", native_tag)
                and native_tag != tag, "expected distinct Web and native tags")
        archive = f"ShinkiEMU-Web-Manager-{tag}.zip"
    else:
        archive = f"ShinkiEMU-Manager-{tag}-web.zip"
    require(set(pin["assets"]) == {archive, "manager-web.json"}, "wrong Web archive or receipt")
    require(pin["assets"][archive][2] == "sha256:" + pin["sha256"], "wrong Web digest")
    return archive


def promote(pin, root):
    tag, commit = pin["tag"], pin["commit"]
    receipt = "manager-web.json"
    release_url = f"{base}/releases/{pin['release_id']}"
    sources = json.loads((root / "data/shinkiemu/site-sources.json").read_bytes())
    archive = web_archive(pin, sources["manager_release_tag"])
    # Catalog intake verifies producers and manifests. Recheck every published Web mirror.
    feed = root / "data/shinkiemu/v3"
    catalog = (feed / "cores.json").read_bytes()
    index = json.loads((feed / "index.json").read_bytes())
    require(dict(path="cores.json", size=len(catalog), sha256=sha(catalog)) in index["files"],
            "bad catalog digest")
    reviewed = json.loads(Path("build/web-producers.json").read_bytes())
    remaining = set(reviewed)
    for entry in json.loads(catalog)["entries"]:
        if entry["platform"] != "web":
            continue
        row = entry["release"]
        digest = row["sha256"]
        require(entry["abi_layout"] == api["LAYOUT"] and accepts(pin, entry["variant"])
                and entry["architecture"] == "wasm32" and row["platform"] == "web-wasm32"
                and entry["target"] == row["runtime"]["target"]
                and len(digest) == 64 and all(c in "0123456789abcdef" for c in digest),
                "unexpected Web target")
        plugin = row["plugin_id"]
        proof = reviewed.get(plugin)
        if proof and proof["sha256"] == digest:
            require(plugin in remaining and entry["variant"] == proof["variant"]
                    and row["repo"] == proof["repo"] and row["release_tag"] == proof["tag"],
                    "wrong Web release profile")
            remaining.remove(plugin)
        mirror = feed / "assets" / (digest + ".zip")
        check_mirror(mirror, row, proof)

    require(not remaining, "missing reviewed Web release")

    def inspect():
        release = read(release_url)
        require(release["url"] == release_url and release["id"] == pin["release_id"]
                and release["tag_name"] == tag and release["target_commitish"] == commit
                and release["published_at"] and not release["draft"] and not release["prerelease"]
                and read(f"{base}/commits/{tag}")["sha"] == commit, "wrong stable release")
        for name in (archive, receipt):
            item, = [a for a in release["assets"] if a["name"] == name]
            require(item["state"] == "uploaded" and
                    [item["id"], item["size"], item["digest"]] == pin["assets"][name]
                    and 0 < item["size"] <= 536870912, "wrong release asset")

    inspect()
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        for name in (receipt, archive):
            asset, size, digest = pin["assets"][name]
            request = Request(f"{base}/releases/assets/{asset}", headers={"Accept": "application/octet-stream"})
            with github(request, timeout=120) as response:
                data = response.read(size + 1)
            require(len(data) == size and "sha256:" + sha(data) == digest, "asset mismatch")
            if name == receipt:
                require(json.loads(data) == {k: pin[k] for k in ("commit", "tag", "sha256")},
                        "incorrect paired receipt")
        path = Path(tmp) / archive
        path.write_bytes(data)
        with ZipFile(path) as package:
            manifest = json.loads(package.read("manager.json"))
            if pin.get("web_profile") == "browser-portable-v1":
                require("isolate.js" in package.namelist() and
                        b"credentialless" in package.read("isolate.js") and
                        b"repository_profiles" in package.read("catalog.js"),
                        "stable Manager missing portable host support")
            require(manifest["repository"] == "Project-Shinkirou/ShinkiEMU"
                    and manifest["version"] == tag and {"index.html", "manager.js", "worker.js",
                    "catalog.js", "pkg/shinki_emu_manager_web_bg.wasm"} <= set(package.namelist()),
                    "invalid stable Manager")
        dest = api["stage"](pin, path, Path(tmp))
        inspect()
        dest.rename(root / "shinkiemu/manager/stable")


if __name__ == "__main__":
    promote(json.loads(Path("build/stable-manager.json").read_bytes()), Path("dist"))
