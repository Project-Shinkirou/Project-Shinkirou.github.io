"""Stage a reviewed standalone Manager under its commit, never over /play/."""
import hashlib
import json
from pathlib import Path
import re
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
    print(dest)


if __name__ == "__main__":
    pin = json.loads(Path(sys.argv[1]).read_bytes())
    if len(sys.argv) == 3:
        archive = Path(sys.argv[2])
    else:
        tag = pin["tag"]
        if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?", tag):
            raise ValueError(tag)
        archive = Path(".work/manager.zip")
        url = f"https://github.com/Project-Shinkirou/ShinkiEMU/releases/download/{tag}/ShinkiEMU-Manager-{tag}-web.zip"
        urllib.request.urlretrieve(url, archive)
    stage(pin, archive, Path("dist"))
