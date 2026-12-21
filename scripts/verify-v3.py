"""Read back the exact Pages snapshot and its digest-addressed mirrors."""
import hashlib
import json
import re
import sys
import urllib.request

BASE = "https://project-shinkirou.github.io/data/shinkiemu/v3/"


def check(path, digest, limit, size=None):
    if not re.fullmatch("[a-f0-9]{64}", digest) or not 0 < limit <= 536870912:
        raise ValueError("invalid v3 bounds")
    url = BASE + path
    with urllib.request.urlopen(url, timeout=120) as response:
        if response.geturl() != url:
            raise ValueError("unexpected redirect")
        data = response.read(limit + 1)
    if len(data) > limit or (size is not None and len(data) != size) or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("deployed data mismatch: " + path)
    return data


def verify(expected):
    index = json.loads(check("index.json", expected, 8388608))
    check("snapshots/" + expected + "/index.json", expected, 8388608)
    for file in index["files"]:
        path = file["path"]
        data = check(path, file["sha256"], file["size"], file["size"])
        if path == "cores.json":
            for item in json.loads(data)["entries"]:
                if item["platform"] == "web":
                    row = item["release"]
                    check("assets/" + row["sha256"] + ".zip", row["sha256"], row["size"], row["size"])


if __name__ == "__main__":
    verify(sys.argv[1])
