"""Build a small search-only snapshot. Never rewrite VNDB display titles or release data."""
import argparse
import hashlib
import json
import re
import tempfile
import time
import unicodedata
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEED = ROOT / "build/search-aliases.json"
USER_AGENT = "Project-Shinkirou/portal/1.0 (https://github.com/Project-Shinkirou/Project-Shinkirou.github.io)"
LATEST = "https://raw.githubusercontent.com/bangumi/Archive/master/aux/latest.json"
ARCHIVE = "https://github.com/bangumi/Archive/releases/download/archive/"
# A bundle linked to its bonus story would pollute the main title and the bonus.
EXCLUDE = {424578}
# Nextmoe refs, manually verified against VNDB release dates, studio and title.
# Require the original game title and date while the Bangumi VNDB field is empty.
REVIEWED = {
    472597: ("v48838", "FORTUNE×WORLD～僕らがゲームを作る理由～", "2026-10-30"),
    560072: ("v60331", "とける風花と白うさぎ", "2026-08-16"),
}
GENERIC = {"pc", "android", "windows", "steam", "psp", "switch", "ios", "demo", "web"}


def names(values):
    cleaned = {}
    for value in values:
        if not isinstance(value, str):
            continue
        text = " ".join(value.split())
        key = unicodedata.normalize("NFKC", text).casefold()
        if (2 <= len(text) <= 180 and key not in GENERIC and not key.isdecimal()
                and not re.search(r'https?://|[<>{}\[\]\x00-\x1f\u202a-\u202e\u2066-\u2069]', text)
                and any(c.isalnum() for c in text)):
            cleaned.setdefault(key, text)
    return list(cleaned.values())[:96]


def bangumi(row):
    if row.get("type") != 4 or row["id"] in EXCLUDE:
        return None
    box = row["infobox"].replace("\r", "")
    links = set(re.findall(r'(?i)https?://(?:www\.)?vndb\.org/(v[1-9]\d*)(?=[\s\]?#/]|$)', box))
    reviewed = REVIEWED.get(row["id"])
    if reviewed and (row.get("name"), row.get("date")) == reviewed[1:]:
        links.add(reviewed[0])
    if len(links) != 1:
        return None
    values = [row.get("name"), row.get("name_cn")]
    for match in re.finditer(r'(?ms)^\s*\|\s*(?:别名|別名|中文名)\s*=(.*?)(?=^\s*\||^\s*}}|\Z)', box):
        field = match[1].strip()
        for raw in re.findall(r'\[([^\[\]\n]+)\]', field) or [field]:
            label = raw.split("|", 1)[-1].strip()
            values.append(label)
            if row["id"] == 200763 and "、" in label:
                values.extend(label.split("、"))
    return links.pop(), names(values)


def read_dump(path, ids):
    rows = {vid: {} for vid in ids}
    reviewed = [str(sid).encode() for sid in REVIEWED]
    with zipfile.ZipFile(path) as archive:
        with archive.open("subject.jsonlines") as subjects:
            for line in subjects:
                if b"vndb.org/v" not in line.lower() and not any(i in line[:64] for i in reviewed):
                    continue
                subject = json.loads(line)
                entry = bangumi(subject)
                if entry and entry[0] in rows and entry[1]:
                    rows[entry[0]][str(subject["id"])] = entry[1]
    return rows


def vndb_names(item):
    values = [item["title"], item.get("alttitle"), *item["aliases"]]
    for title in item["titles"]:
        values.extend([title["title"], title.get("latin")])
    return names(values)


def request(url, payload=None):
    body = json.dumps(payload).encode() if payload else None
    return urllib.request.urlopen(urllib.request.Request(url, body, headers={
        "User-Agent": USER_AGENT, "Content-Type": "application/json",
    }), timeout=45)


def refresh_vndb(rows):
    ids = sorted(rows)
    for start in range(0, len(ids), 25):
        chunk = ids[start:start + 25]
        filters = [["id", "=", vid] for vid in chunk]
        payload = {"filters": ["or", *filters] if len(filters)>1 else filters[0],
                   "fields": "title,alttitle,aliases,titles.title,titles.latin", "results": len(chunk)}
        with request("https://api.vndb.org/kana/vn", payload) as stream:
            items = json.load(stream)["results"]
        if sorted(x["id"] for x in items) != chunk:
            raise ValueError("Incomplete VNDB batch")
        for item in items:
            rows[item["id"]]["vndb"] = vndb_names(item)
        if start + len(chunk) < len(ids):
            time.sleep(1)


def checked_download(meta, path):
    name = meta["name"]
    if (not re.fullmatch(r"dump-\d{4}-\d\d-\d\d\.\d{6}Z\.zip", name)
            or meta["browser_download_url"] != ARCHIVE + name or not 0 < meta["size"] <= 1_000_000_000):
        raise ValueError("Unexpected archive descriptor")
    digest = hashlib.sha256()
    with request(ARCHIVE + name) as response, path.open("wb") as out:
        while chunk := response.read(1024*1024):
            digest.update(chunk)
            out.write(chunk)
            if out.tell() > meta["size"]:
                raise ValueError("Oversized archive")
    if path.stat().st_size != meta["size"] or "sha256:"+digest.hexdigest() != meta["digest"]:
        raise ValueError("Bangumi archive mismatch")


def work_ids(titles, patch_dir=None):
    ids = set(json.loads(titles.read_bytes())["vn"])
    # The portal merges v3-only recipes after the prepared VNDB title list.
    if patch_dir:
        for path in patch_dir.glob("*.json"):
            patch = json.loads(path.read_bytes())
            ids.update(release["vn_id"] for release in patch["releases"])
    if not all(re.fullmatch("v[1-9][0-9]*", key) for key in ids):
        raise ValueError("invalid VNDB ID")
    return sorted(ids)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("titles", type=Path, help="prepared/data/vndb.json")
    parser.add_argument("--patch-dir", type=Path, help="shinki-metadata/patches/catalog-v3")
    parser.add_argument("--output", type=Path, default=SEED)
    parser.add_argument("--archive", type=Path, help="local Bangumi Archive ZIP")
    parser.add_argument("--offline-fallback", action="store_true")
    args = parser.parse_args()
    ids = work_ids(args.titles, args.patch_dir)
    old = json.loads(SEED.read_bytes()) if SEED.exists() else {"works": {}, "archive": ""}
    if args.output.exists():
        cached = json.loads(args.output.read_bytes())
        if cached["archive"] >= old["archive"]:
            old = cached
    rows = {vid: old["works"].get(vid, {"vndb": [], "bangumi": {}}) for vid in ids}
    archive = old["archive"]
    errors = []
    try:
        refresh_vndb(rows)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        errors.append(f"VNDB: {exc}")
    try:
        with tempfile.TemporaryDirectory() as tmp:
            path = args.archive
            if not path:
                with request(LATEST) as response:
                    meta = json.load(response)
                if meta["name"] != archive or set(ids)-old["works"].keys() or not all(row["bangumi"] for row in rows.values()):
                    path = Path(tmp) / Path(meta["name"]).name
                    checked_download(meta, path)
            if path:
                matches = read_dump(path, rows)
                if ids and not any(matches.values()):
                    raise ValueError("no matching Bangumi subjects")
                for vid in rows:
                    rows[vid]["bangumi"] = matches[vid]
                archive = path.name
    except (OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile) as exc:
        errors.append(f"Bangumi: {exc}")
    if errors and not args.offline_fallback:
        raise RuntimeError("; ".join(errors))
    for error in errors:
        print(f"::warning::Using last available aliases for unavailable data ({error})")
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps({"archive": archive,"works": rows},ensure_ascii=False,
                                      indent=2, sort_keys=True)+"\n", encoding="utf-8", newline="\n")
    print(f"{archive}: {len(rows)} works, {sum(bool(v['bangumi']) for v in rows.values())} Bangumi matches")


if __name__ == "__main__":
    main()
