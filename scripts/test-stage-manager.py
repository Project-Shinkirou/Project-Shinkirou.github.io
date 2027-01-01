"""Offline promotion contract tests. No credentials, tags or live releases."""
import io
import json
from pathlib import Path
import runpy
import tempfile
from unittest.mock import patch
import zipfile

api = runpy.run_path(str(Path(__file__).with_name("stage-manager.py")))
stable = runpy.run_path(str(Path(__file__).with_name("stage-stable.py")))
accepts = stable["accepts"]
web_archive = stable["web_archive"]
digest = "a" * 64
receipt = [2, 149, "sha256:" + "b" * 64]
package = [1, 200, "sha256:" + digest]
combined = {"tag": "0.8.4", "sha256": digest, "assets": {
    "ShinkiEMU-Manager-0.8.4-web.zip": package, "manager-web.json": receipt}}
separate = {"tag": "1.0.1", "native_tag": "1.0.0", "sha256": digest, "assets": {
    "ShinkiEMU-Web-Manager-1.0.1.zip": package, "manager-web.json": receipt}}
assert web_archive(combined, "0.8.4") == "ShinkiEMU-Manager-0.8.4-web.zip"
assert web_archive(separate, "1.0.0") == "ShinkiEMU-Web-Manager-1.0.1.zip"
for pin, native in [(separate, "1.0.1"), (combined, "1.0.0"),
                    (dict(separate, tag="1.0.0"), "1.0.0"),
                    (dict(separate, sha256="c" * 64), "1.0.0"),
                    (dict(separate, assets=combined["assets"]), "1.0.0")]:
    try:
        web_archive(pin, native)
    except ValueError:
        pass
    else:
        raise AssertionError("invalid release pairing accepted")

profile = "browser-portable-v1"
assert accepts({"tag": "0.6.3"}, "browser")
assert not accepts({"tag": "0.6.3", "web_profile": profile}, profile)
assert not accepts({"tag": "0.7.0"}, profile)
assert not accepts({"tag": "0.7.0", "web_profile": profile}, "future")
assert accepts({"tag": "0.7.0", "web_profile": profile}, profile)
sha, promote = api["sha"], api["promote"]
commit = "1" * 40
revision = "2" * 40
tag = "web-" + commit


def store(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    digest = sha(buf.getvalue())
    (folder / (digest + ".zip")).write_bytes(buf.getvalue())
    return digest


def checked_pin(layout, session="finished", rebuild=True, repo="fixture"):
    spec = dict(target="wasm32-unknown-unknown", plugin_id="fixture", version="1.0.0", license="MIT", abi_layout=layout)
    files = {"web.json": json.dumps(spec).encode(), "source-commit.txt": revision.encode(),
             "adapter.js": b"adapter", "bindings.js": b"bindings", "shinki_emu_core.wasm": b"core"}
    manifest = dict(schema="shinki.emu.core_package.v2", plugin_id="fixture", version="1.0.0",
                    runtime=dict(target="wasm32-unknown-unknown"), abi=api["ABI"],
                    library="shinki_emu_core.wasm",
                    files=[dict(path=k, sha256=sha(v)) for k, v in files.items()])
    digest = store({**files, "core.json": json.dumps(manifest)})
    manager.update(receipt_commit=revision, asset=dict(repo=repo, release_id=1, asset_id=11))
    core = dict(asset=dict(repo="fixture", release_id=2, asset_id=12), commit=revision, repo="fixture", dependencies={"CoreKit": revision},
                sha256=digest, rebuild_sha256=digest if rebuild else "0" * 64, session=session)
    report = dict(manager=manager, cores=[core], rollback="passed", switch="passed",
                  evidence="Synthetic test only")
    data = json.dumps(report).encode()
    (folder / "acceptance.json").write_bytes(data)
    return dict(manager, cores=[core], acceptance_sha256=sha(data))


def github(url, timeout):
    if not isinstance(url, str):
        assert url.get_header("Accept") == "application/octet-stream"
        return io.BytesIO(assets[int(url.full_url.split("/")[-1])].read_bytes())
    if "/releases/" in url:
        release_id = int(url.split("/")[-1])
        path = assets[release_id + 10]
        data = dict(id=release_id, immutable=immutable, draft=False, published_at="2026", url=url,
                    tag_name=manager["tag"] if release_id == 1 else "1.0.0", assets=[
            dict(id=release_id + 10, state="uploaded",
                 browser_download_url="https://github.com/Project-Shinkirou/fixture/releases/download/1.0.0/core.zip",
                 digest="sha256:" + path.stem, size=path.stat().st_size)])
    elif url.startswith("https://raw.githubusercontent.com/"):
        data = {k: manager[k] for k in ("commit", "tag", "sha256", "run_id")}
    elif "/compare/" in url:
        rev = url.split("/compare/")[1][:40]
        data = dict(merge_base_commit=dict(sha=rev))
    elif expired:
        raise AssertionError("rollback touched Actions")
    elif url.endswith("/jobs"):
        data = dict(jobs=[dict(name="Verify Web ZIP " + manager["sha256"], conclusion="success")])
    else:
        data = dict(head_sha=commit, head_branch="main", event="workflow_dispatch",
                    path=".github/workflows/manager-web.yml", conclusion="success")
    return io.BytesIO(json.dumps(data).encode())


def reject(pin):
    try:
        promote(pin, folder, root)
    except ValueError as exc:
        print("Rejected", exc)
    else:
        raise AssertionError("unexpected promotion")
    assert not (root / "shinkiemu/manager" / commit).exists()


with tempfile.TemporaryDirectory() as directory, patch("urllib.request.urlopen", github):
    folder = Path(directory)
    root = folder / "dist"
    legacy = root / "shinkiemu/play/index.html"
    legacy.parent.mkdir(parents=True)
    legacy.write_bytes(b"legacy")
    stable = root / "data/latest.json"
    stable.parent.mkdir()
    stable.write_bytes(b"stable")
    files = {name: b"fixture" for name in ("index.html", "manager.js", "worker.js",
                                          "pkg/shinki_emu_manager_web_bg.wasm")}
    manifest = dict(schema="shinki.manager.web.v1", repository="Project-Shinkirou/ShinkiEMU",
                    commit=commit, tag=tag, abi_layout=api["LAYOUT"],
                    files={k: sha(v) for k, v in files.items()})
    manager = dict(commit=commit, tag=tag, run_id=1,
                   sha256=store({**files, "manager.json": json.dumps(manifest)}))
    expired = False
    immutable = True
    assert api["manager_run"](manager) == manager
    with patch("urllib.request.urlopen", lambda *a, **kw: io.BytesIO(b'{"head_sha":"wrong"}')):
        try:
            api["manager_run"](manager)
        except ValueError as exc:
            print("Rejected", exc)
        else:
            raise AssertionError("unrelated workflow accepted")
    expired = True
    def bind(record):
        global assets, feed
        feed = root / "data/shinkiemu/v3"
        (feed / "assets").mkdir(parents=True, exist_ok=True)
        digest = record["cores"][0]["sha256"]
        path = folder / (digest + ".zip")
        (feed / "assets" / path.name).write_bytes(path.read_bytes())
        with zipfile.ZipFile(path) as z:
            row = json.loads(z.read("core.json"))
        repo = "https://github.com/Project-Shinkirou/fixture"
        row.update(platform="web-wasm32", repo=repo, release_tag="1.0.0",
                   url=repo + "/releases/download/1.0.0/core.zip", sha256=digest, size=path.stat().st_size)
        entry = dict(platform="web", variant="browser", architecture="wasm32",
                     abi_layout=api["LAYOUT"], target=row["runtime"]["target"], release=row)
        data = json.dumps(dict(schema="shinki.emu.core_repository.v3", entries=[entry])).encode()
        (feed / "cores.json").write_bytes(data)
        (feed / "index.json").write_text(json.dumps(dict(files=[dict(
            path="cores.json", size=len(data), sha256=sha(data))])))
        assets = {11: folder / (record["sha256"] + ".zip"),
                  12: folder / (record["cores"][0]["sha256"] + ".zip")}
    bad = checked_pin("legacy")
    bind(bad)
    reject(bad)
    for options in (dict(session="crash"), dict(rebuild=False), dict(repo="ShinkiEMU")):
        bad = checked_pin(api["LAYOUT"], **options)
        bind(bad)
        reject(bad)
    pin = checked_pin(api["LAYOUT"])
    bind(pin)
    immutable = False
    for change in (dict(draft=True), dict(published_at=None), dict(id=999),
                   dict(tag_name="wrong"), dict(url="wrong"), dict(assets=[])):
        def wrong(url, timeout):
            if isinstance(url, str) and "/releases/" in url:
                return io.BytesIO(json.dumps(json.load(github(url, timeout)) | change).encode())
            return github(url, timeout)
        with patch("urllib.request.urlopen", wrong):
            reject(pin)
    reads = []
    def changed(url, timeout):
        response = github(url, timeout)
        if isinstance(url, str) and url.endswith("/releases/2"):
            reads.append(url)
            if len(reads) == 2:
                payload = json.load(response)
                payload["assets"][0]["digest"] = "sha256:" + "0"*64
                return io.BytesIO(json.dumps(payload).encode())
        return response
    with patch("urllib.request.urlopen", changed):
        reject(pin)
    assert len(reads) == 2
    reject(dict(pin, cores=[]))
    reject(dict(pin, tag="preview-" + commit))
    reject(dict(pin, sha256="0" * 64))
    reject(dict(pin, acceptance_sha256="0" * 64))
    with patch("urllib.request.urlopen", lambda *a, **kw: io.BytesIO(b'{"head_sha":"wrong"}')):
        reject(pin)
    core_path = folder / (pin["cores"][0]["sha256"] + ".zip")
    good = core_path.read_bytes()
    core_path.write_bytes(b"tamper")
    reject(pin)
    core_path.write_bytes(good)
    mirror = feed / "assets" / core_path.name
    mirror.write_bytes(b"wrong staged bytes")
    reject(pin)
    mirror.write_bytes(good)
    target = promote(pin, folder, root)
    assert not (target / "v2").exists()
    data = (feed / "cores.json").read_bytes()
    assert len(json.loads(data)["entries"]) == 1
    assert json.loads((feed / "index.json").read_bytes())["files"][0]["sha256"] == sha(data)
    assert legacy.read_bytes() == b"legacy" and stable.read_bytes() == b"stable"
    original = (target / "manager.json").read_bytes()
    previous = (manager, pin, (folder / "acceptance.json").read_bytes())
    for version in ("3" * 40, "1" * 40):
        commit = version
        tag = "web-" + commit
        manifest.update(commit=commit, tag=tag)
        manager = dict(commit=commit, tag=tag, run_id=1,
                       sha256=store({**files, "manager.json": json.dumps(manifest)}))
        # Pages builds into a clean output tree for each reviewed revision.
        root = folder / ("next" if version.startswith("3") else "rollback")
        root.mkdir()
        if version.startswith("3"):
            next_pin = checked_pin(api["LAYOUT"])
        else:
            manager, next_pin, record = previous
            (folder / "acceptance.json").write_bytes(record)
        bind(next_pin)
        target = promote(next_pin, folder, root)
        assert target.name == version
    assert (target / "manager.json").read_bytes() == original
    assert (feed / "cores.json").read_bytes() == data
    print("Promotion and rollback passed without Actions history. Legacy and stable files unchanged.")

# The asset CDN must never receive the API token.
import os
import urllib.request
with patch.dict(os.environ, {"PORTAL_READ_TOKEN": "fixture"}), patch("urllib.request.urlopen") as opened:
    api["github_open"]("https://api.github.com/repos/Project-Shinkirou/example", timeout=30)
    req = opened.call_args.args[0]
    assert req.get_header("Authorization") == "Bearer fixture"
    redirect = urllib.request.HTTPRedirectHandler().redirect_request(
        req, None, 302, "Found", {}, "https://example.org/asset")
    assert not redirect.has_header("Authorization")
