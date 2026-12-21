"""Verify the independent player without changing the production v2 catalog."""

import hashlib
import json
import shutil
import zipfile
from pathlib import Path

root = Path(".work/player/web")
pins = json.loads(Path("build/web-player.json").read_bytes())
index = json.loads((root / "v2/index.json").read_bytes())
assert index["source_commit"] == pins["manager"]
data = (root / "v2/cores.json").read_bytes()
assert hashlib.sha256(data).hexdigest() == index["files"][0]["sha256"]
(entry,) = json.loads(data)["entries"]
assert entry["abi"] == "shinki.emu.native.c.v4"
archive = root / "v2/ethornell-rs-web.zip"
assert entry["url"] == pins["base"] + "v2/" + archive.name
assert hashlib.sha256(archive.read_bytes()).hexdigest() == entry["sha256"]
with zipfile.ZipFile(archive) as package:
    assert package.read("source-commit.txt").decode() == pins["producer"]
    assert package.testzip() is None
    assert json.loads(package.read("web.json"))["patchTransform"] == 1
    assert b"CoreKitPatch" in package.read("bindings.js")
for name in (
    "index.html",
    "startup.js",
    "directory.js",
    "platform.js",
    "services.js",
    "core-loader.js",
    "patch-io.js",
    "patch-worker.js",
    "shinki-patch-worker.js",
    "shinki_patch_worker.wasm",
    "LICENSE-repugnant-pickle.txt",
    "gpu.js",
    "THIRD_PARTY_NOTICES.md",
    "shinkiemu-icon.svg",
    "shinkiemu-mark.svg",
    "shinkirou-mark.svg",
    "pkg/shinki_emu_manager_web_bg.wasm",
    "NotoSansJP-Variable.ttf",
    "NotoSansSC-Variable.ttf",
):
    assert (root / name).stat().st_size > (300 if name == "core-loader.js" else 1024)
for shader in ("lanczos3", "deband", "scale2x", "xbrz", "sharp_bilinear", "fsr1_easu", "fsr1_rcas"):
    assert "@compute" in (root / "effects" / f"{shader}.wgsl").read_text("utf8")
html = (root / "index.html").read_text("utf8")
assert "__MANAGER_VERSION__" not in html and 'id="locker"' in html
with (root / "shinki_patch_worker.wasm").open("rb") as worker:
    assert worker.read(8) == bytes.fromhex("0061736d01000000")
assert "shinki_patch_worker.wasm" in (root / "shinki-patch-worker.js").read_text("utf8")
wasm = root / "pkg/shinki_emu_manager_web_bg.wasm"
assert f'data-bytes="{wasm.stat().st_size}"' in html
assert (root / "viewport.js").is_file()
assert "../viewport.js" in (root / "pkg/shinki_emu_manager_web.js").read_text("utf8")
assert 'id="splash"' in html and 'class="mirage-horizon"' in html
# Localize the pinned shell's release labels only in the staged copy.
# Keep all browser requirements, warnings and saved source names intact.
shell = (root / "manager.js").read_bytes()
for old, new in (
    ("name: 'Web • Experimental'", "name: 'Web'"),
    ("实验版 · 桌面 Chrome", "桌面 Chrome"),
    ("実験版 · デスクトップ Chrome", "デスクトップ Chrome"),
    ("Experimental · Desktop Chrome", "Desktop Chrome"),
):
    if shell.count(old.encode()) != 1:
        raise ValueError(f"Review pinned Web player wording: {old}")
    shell = shell.replace(old.encode(), new.encode())
destination = Path("dist/shinkiemu/play")
shutil.copytree(root, destination, dirs_exist_ok=True)
(destination / "manager.js").write_bytes(shell)
