"""Stage a reviewed standalone Manager under its commit, never over /play/."""
import hashlib
import os
import json
from pathlib import Path
import re
import tempfile
from functools import cache
import sys
import urllib.request
import zipfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def stage(pin, archive, root):
    commit = pin["commit"]
    if not re.fullmatch("[0-9a-f]{40}", commit) or sha(archive.read_bytes()) != pin["sha256"]:
        raise ValueError("wrong Manager commit or archive digest")
    dest = root / "shinkiemu/manager" / commit
    with zipfile.ZipFile(archive) as z:
        manifest = json.loads(z.read("manager.json"))
        if (manifest["schema"], manifest["commit"], manifest["tag"], manifest["abi_layout"]) != (
            "shinki.manager.web.v1", commit, pin["tag"], "53484b4900040002"
        ):
            raise ValueError("wrong Manager identity or ABI")
        files = manifest["files"]
        names = z.namelist()
        if len(names) != len(files) + 1 or set(names) != set(files) | {"manager.json"}:
            raise ValueError("unexpected archive contents")
        for name in names:
            if (not re.fullmatch(r"[A-Za-z0-9_./-]+", name)
                    or any(part in ("", ".", "..", "v2", "cores") for part in name.split("/"))):
                raise ValueError(name)
            if name in files and sha(z.read(name)) != files[name]:
                raise ValueError(name)
        dest.mkdir(parents=True)
        z.extractall(dest)
    return dest


ORG = "Project-Shinkirou"
ABI = "shinki.emu.native.c.v4"
LAYOUT = "53484b4900040002"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def github_open(source, *, timeout):
    """Use the Pages job's read token only on the initial GitHub API request."""
    token = os.environ.get("PORTAL_READ_TOKEN")
    if token:
        request = urllib.request.Request(source) if isinstance(source, str) else source
        require(request.full_url.startswith(f"https://api.github.com/repos/{ORG}/"),
                "unexpected GitHub API origin")
        request.add_unredirected_header("Authorization", "Bearer " + token)
        source = request
    return urllib.request.urlopen(source, timeout=timeout)


@cache
def public_main(repo, revision, branch="main"):
    require(re.fullmatch(r"[A-Za-z0-9_-]+", repo) and
            re.fullmatch("[0-9a-f]{40}", revision), "invalid source")
    if branch != "main":
        with github_open(f"https://api.github.com/repos/{ORG}/{repo}", timeout=30) as response:
            require(json.load(response)["default_branch"] == branch and re.fullmatch(r"[\w.-]+", branch),
                    "unexpected default branch")
    url = f"https://api.github.com/repos/{ORG}/{repo}/compare/{revision}...{branch}?per_page=1"
    with github_open(url, timeout=30) as response:
        result = json.load(response)
    require(result["merge_base_commit"]["sha"] == revision, "not on public main")


def manager_run(pin):
    run_id = pin["run_id"]
    require(type(run_id) is int and run_id > 0, "invalid run")
    url = f"https://api.github.com/repos/{ORG}/ShinkiEMU/actions/runs/{run_id}"
    with github_open(url, timeout=30) as response:
        run = json.load(response)
    require(run["head_sha"] == pin["commit"] and run["head_branch"] == "main"
            and run["path"] == ".github/workflows/manager-web.yml"
            and run["event"] == "workflow_dispatch" and run["conclusion"] == "success",
            "not an approved Web build")
    with github_open(url + "/jobs", timeout=30) as response:
        jobs = json.load(response)["jobs"]
    require(any(j["name"] == "Verify Web ZIP " + pin["sha256"]
                and j["conclusion"] == "success" for j in jobs), "unverified Web ZIP")
    return {k: pin[k] for k in ("commit", "tag", "sha256", "run_id")}


def reviewed_cut(pin):
    # Protected Manager main keeps the small receipt after Actions retention.
    revision = pin["receipt_commit"]
    public_main("ShinkiEMU", revision)
    url = (f"https://raw.githubusercontent.com/{ORG}/ShinkiEMU/{revision}/"
           f"build/web-receipts/{pin['commit']}.json")
    with urllib.request.urlopen(url, timeout=30) as response:
        receipt = json.load(response)
    require(receipt == {k: pin[k] for k in ("commit", "tag", "sha256", "run_id")},
            "wrong reviewed Web receipt")


def artifact(folder, proof, row=None):
    digest = proof["sha256"]
    require(re.fullmatch("[0-9a-f]{64}", digest), "invalid digest")
    ref = proof["asset"]
    repo = ref["repo"]
    require(re.fullmatch(r"[A-Za-z0-9_.-]+", repo) and repo not in (".", "..")
            and repo.lower() != "shinkiemu"
            and all(type(ref[k]) is int and ref[k] > 0 for k in ("release_id", "asset_id")),
            "expected an independent release asset")
    url = f"https://api.github.com/repos/{ORG}/{repo}/releases"
    tag = proof["tag"] if row is None else row["release_tag"]
    if row is not None:
        require(repo == proof["repo"] and row["sha256"] == digest, "wrong producer")
    def inspect_release():
        source = url + "/" + str(ref["release_id"])
        with github_open(source, timeout=30) as response:
            release = json.load(response)
        require(release.get("draft") is False and release.get("published_at")
                and release.get("url") == source and release.get("tag_name") == tag
                and release["id"] == ref["release_id"], "wrong release source or publication")
        matches = [a for a in release["assets"] if a["id"] == ref["asset_id"]]
        require(len(matches) == 1 and matches[0]["state"] == "uploaded", "wrong asset")
        a = matches[0]
        if row is not None:
            require(a["browser_download_url"] == row["url"] and a["size"] == row["size"],
                    "asset differs from catalog")
        return a
    asset = inspect_release()
    require(asset and asset["digest"] == "sha256:" + digest and 0 < asset["size"] <= 536870912,
            "unverified release asset")
    request = urllib.request.Request(url + "/assets/" + str(asset["id"]),
                                     headers={"Accept": "application/octet-stream"})
    path = folder / (digest + ".zip")
    with github_open(request, timeout=120) as response, path.open("xb") as out:
        remaining = asset["size"]
        while block := response.read(1024 * 1024):
            remaining -= len(block)
            require(remaining >= 0, "oversized archive")
            out.write(block)
    require(remaining == 0 and sha(path.read_bytes()) == digest, "archive mismatch")
    again = inspect_release()
    require(all(again[k] == asset[k] for k in ("id", "digest", "size", "browser_download_url")),
            "asset changed during download")
    return path


def check_pair(path, proof, row):
    public_main(proof["repo"], proof["commit"], proof.get("branch", "main"))
    require(row["repo"] == f"https://github.com/{ORG}/" + proof["repo"] and
            proof["asset"]["repo"] == proof["repo"] and
            row["url"].startswith(row["repo"] + "/releases/download/" + row["release_tag"] + "/"),
            "wrong producer asset")
    require(proof["dependencies"] and proof["rebuild_sha256"] == proof["sha256"]
            and proof["session"] == "finished", "missing rebuild or lifecycle acceptance")
    for repo, commit in proof["dependencies"].items():
        public_main(repo, commit)
    with zipfile.ZipFile(path) as z:
        spec = json.loads(z.read("web.json"))
        core = json.loads(z.read("core.json"))
        commit = (core["identity"]["adapter"]["commit"] if "identity" in core
                  else z.read("source-commit.txt").decode())
        require(commit == proof["commit"]
                and core["schema"] == "shinki.emu.core_package.v2"
                and core["abi"] == ABI and spec["abi_layout"] == LAYOUT
                and core["library"] == "shinki_emu_core.wasm"
                and core["runtime"]["target"] in ("wasm32-unknown-unknown", "wasm32-unknown-emscripten")
                and core["runtime"]["target"] == spec["target"]
                and all(core.get(key) == row.get(key) for key in ("plugin_id", "abi", "runtime", "version", "identity"))
                and spec["plugin_id"] == core["plugin_id"]
                and spec["version"] == core["version"], "core source or layout mismatch")
        files = core["files"]
        names = {item["path"] for item in files}
        require({"adapter.js", "bindings.js", core["library"], "web.json"} <= names
                and len(names) == len(files) == len(z.namelist()) - 1
                and set(z.namelist()) == names | {"core.json"}
                and all(sha(z.read(f["path"])) == f["sha256"] for f in files),
                "core contents mismatch")


def promote(pin, folder, root):
    commit = pin["commit"]
    require(pin["tag"] == "web-" + commit and pin["cores"], "expected Web cut and nonempty feed")
    public_main("ShinkiEMU", commit)
    reviewed_cut(pin)
    # The separately reviewed acceptance record binds the exact pair and test evidence.
    report = (folder / "acceptance.json").read_bytes()
    require(sha(report) == pin["acceptance_sha256"], "wrong review record")
    review = json.loads(report)
    require(review["manager"] == {k: pin[k] for k in ("commit", "tag", "sha256", "run_id", "asset", "receipt_commit")}
            and review["cores"] == pin["cores"] and review["rollback"] == "passed"
            and review["switch"] == "passed" and review["evidence"], "unreviewed pair")
    feed = root / "data/shinkiemu/v3"
    data = (feed / "cores.json").read_bytes()
    index = json.loads((feed / "index.json").read_bytes())
    require(any(f == dict(path="cores.json", size=len(data), sha256=sha(data)) for f in index["files"]),
            "wrong v3 index")
    catalog = json.loads(data)
    require(catalog["schema"] == "shinki.emu.core_repository.v3", "expected v3")
    rows = {}
    for item in catalog["entries"]:
        if item["platform"] != "web":
            continue
        row = item["release"]
        require(item["abi_layout"] == LAYOUT and item["variant"] in ("browser", "browser-portable-v1")
                and item["architecture"] == "wasm32" and item["target"] == row["runtime"]["target"]
                and row["sha256"] not in rows and row["platform"] == "web-wasm32", "bad Web selection")
        if item["variant"] == "browser-portable-v1":
            require(row["sha256"] not in {proof["sha256"] for proof in pin["cores"]},
                    "archived core profile changed")
        rows[row["sha256"]] = row
    # This archived cut certifies its historical pairs only. New entries are
    # verified by catalog intake and the stable runtime staging step.
    expected = [proof["sha256"] for proof in pin["cores"]]
    require(len(set(expected)) == len(expected) and set(expected) <= rows.keys(),
            "missing reviewed Web releases")
    with tempfile.TemporaryDirectory(dir=root) as scratch:
        archive = artifact(Path(scratch), pin)
        with zipfile.ZipFile(archive) as z:
            require(json.loads(z.read("manager.json"))["repository"] == ORG + "/ShinkiEMU"
                    and {"index.html", "manager.js", "worker.js",
                         "pkg/shinki_emu_manager_web_bg.wasm"} <= set(z.namelist()), "wrong Manager")
        dest = stage(pin, archive, Path(scratch))
        for proof in pin["cores"]:
            digest = proof["sha256"]
            path = artifact(Path(scratch), proof, rows[digest])
            mirror = feed / "assets" / (digest + ".zip")
            require(mirror.stat().st_size == rows[digest]["size"] and sha(mirror.read_bytes()) == digest,
                    "staged mirror differs from release")
            check_pair(path, proof, rows[digest])
        target = root / "shinkiemu/manager" / commit
        target.parent.mkdir(parents=True, exist_ok=True)
        require(not target.exists(), "existing deployment")
        dest.rename(target)
        return target


if __name__ == "__main__":
    source = Path(sys.argv[1])
    pin = json.loads(source.read_bytes())
    if sys.argv[2:] == ["--freeze"]:
        public_main("ShinkiEMU", pin["commit"])
        require(pin["tag"] == "web-" + pin["commit"], "expected a Web cut")
        print(json.dumps(manager_run(pin), sort_keys=True))
    elif len(sys.argv) == 3:
        print(stage(pin, Path(sys.argv[2]), Path("dist")))
    else:
        print(promote(pin, source.parent / "web", Path("dist")))
