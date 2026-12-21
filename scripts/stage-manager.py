"""Stage a reviewed standalone Manager under its commit, never over /play/."""
import hashlib
import json
from pathlib import Path
import re
import shutil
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
            "shinki.manager.web.v1", commit, pin["tag"], "53484b4900040001"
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
LAYOUT = "53484b4900040001"


def require(ok, message):
    if not ok:
        raise ValueError(message)


@cache
def public_main(repo, revision):
    require(re.fullmatch(r"[A-Za-z0-9_-]+", repo) and
            re.fullmatch("[0-9a-f]{40}", revision), "invalid source")
    url = f"https://api.github.com/repos/{ORG}/{repo}/compare/{revision}...main?per_page=1"
    with urllib.request.urlopen(url, timeout=30) as response:
        result = json.load(response)
    require(result["merge_base_commit"]["sha"] == revision, "not on public main")


def manager_run(pin):
    run_id = pin["run_id"]
    require(type(run_id) is int and run_id > 0, "invalid run")
    url = f"https://api.github.com/repos/{ORG}/ShinkiEMU/actions/runs/{run_id}"
    with urllib.request.urlopen(url, timeout=30) as response:
        run = json.load(response)
    require(run["head_sha"] == pin["commit"] and run["head_branch"] == "main"
            and run["path"] == ".github/workflows/manager-web.yml"
            and run["event"] == "workflow_dispatch" and run["conclusion"] == "success",
            "not an approved Web build")
    with urllib.request.urlopen(url + "/jobs", timeout=30) as response:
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


def artifact(folder, proof):
    digest = proof["sha256"]
    require(re.fullmatch("[0-9a-f]{64}", digest), "invalid digest")
    ref = proof["asset"]
    repo = ref["repo"]
    require(re.fullmatch(r"[A-Za-z0-9_.-]+", repo) and repo not in (".", "..")
            and repo.lower() != "shinkiemu"
            and all(type(ref[k]) is int and ref[k] > 0 for k in ("release_id", "asset_id")),
            "expected an independent release asset")
    url = f"https://api.github.com/repos/{ORG}/{repo}/releases"
    with urllib.request.urlopen(url + "/" + str(ref["release_id"]), timeout=30) as response:
        release = json.load(response)
    require(release["immutable"] is True and not release["draft"]
            and release["id"] == ref["release_id"], "not a published immutable release")
    asset = next((a for a in release["assets"] if a["id"] == ref["asset_id"]), None)
    require(asset and asset["digest"] == "sha256:" + digest and 0 < asset["size"] <= 536870912,
            "unverified release asset")
    request = urllib.request.Request(url + "/assets/" + str(asset["id"]),
                                     headers={"Accept": "application/octet-stream"})
    path = folder / (digest + ".zip")
    with urllib.request.urlopen(request, timeout=120) as response, path.open("xb") as out:
        remaining = asset["size"]
        while block := response.read(1024 * 1024):
            remaining -= len(block)
            require(remaining >= 0, "oversized archive")
            out.write(block)
    require(remaining == 0 and sha(path.read_bytes()) == digest, "archive mismatch")
    return path


def core_entry(path, proof, url):
    public_main(proof["repo"], proof["commit"])
    require(proof["dependencies"] and proof["rebuild_sha256"] == proof["sha256"]
            and proof["session"] == "finished", "missing rebuild or lifecycle acceptance")
    for repo, commit in proof["dependencies"].items():
        public_main(repo, commit)
    with zipfile.ZipFile(path) as z:
        spec = json.loads(z.read("web.json"))
        core = json.loads(z.read("core.json"))
        require(z.read("source-commit.txt").decode() == proof["commit"]
                and core["schema"] == "shinki.emu.core_package.v2"
                and core["abi"] == ABI and spec["abi_layout"] == LAYOUT
                and core["library"] == "shinki_emu_core.wasm"
                and core["runtime"]["target"] == "wasm32-unknown-unknown"
                and spec["plugin_id"] == core["plugin_id"]
                and spec["version"] == core["version"], "core source or layout mismatch")
        files = core["files"]
        names = {item["path"] for item in files}
        require({"adapter.js", "bindings.js", core["library"], "web.json", "source-commit.txt"} <= names
                and len(names) == len(files) == len(z.namelist()) - 1
                and set(z.namelist()) == names | {"core.json"}
                and all(sha(z.read(f["path"])) == f["sha256"] for f in files),
                "core contents mismatch")
    entry = {k: core[k] for k in ("plugin_id", "abi", "runtime", "version")}
    return dict(entry, license=spec["license"], release_tag=core["version"],
                platform="web-wasm32", sha256=proof["sha256"], size=path.stat().st_size,
                url=url + path.name)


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
    base = f"https://project-shinkirou.github.io/shinkiemu/manager/{commit}/v2/"
    with tempfile.TemporaryDirectory(dir=root) as scratch:
        archive = artifact(Path(scratch), pin)
        with zipfile.ZipFile(archive) as z:
            require(json.loads(z.read("manager.json"))["repository"] == ORG + "/ShinkiEMU"
                    and {"index.html", "manager.js", "worker.js",
                         "pkg/shinki_emu_manager_web_bg.wasm"} <= set(z.namelist()), "wrong Manager")
        dest = stage(pin, archive, Path(scratch))
        feed = dest / "v2"
        feed.mkdir()
        entries = {}
        for proof in pin["cores"]:
            path = artifact(Path(scratch), proof)
            row = core_entry(path, proof, base)
            require(row["plugin_id"] not in entries, "duplicate plugin")
            entries[row["plugin_id"]] = row
            shutil.copyfile(path, feed / path.name)
        data = json.dumps(dict(schema="shinki.emu.core_repository.v2",
                               entries=list(entries.values()))).encode()
        (feed / "cores.json").write_bytes(data)
        index = dict(schema="shinki.emu.metadata.index.v1", source_commit=commit,
                     generated_at_unix_ms=0, files=[dict(path="cores.json", size=len(data),
                                                       sha256=sha(data))])
        (feed / "index.json").write_text(json.dumps(index), encoding="utf8")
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
