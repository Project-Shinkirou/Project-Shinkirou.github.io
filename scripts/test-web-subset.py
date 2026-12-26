"""Offline checks for tagged release, assembly pins and published Web mirror."""
import base64
import copy
import hashlib
import json
from pathlib import Path
import runpy
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from zipfile import ZipFile

here = Path(__file__).parent
check_sources = runpy.run_path(str(here / "stage-reviewed.py"))["check_runtime_sources"]
check_mirror = runpy.run_path(str(here / "stage-stable.py"))["check_mirror"]


class WebSubset(unittest.TestCase):
    def setUp(self):
        native = dict(display_name="Demo", android_context="required", implementations=[
            dict(plugin_id="a", family_id="first"), dict(plugin_id="b", family_id="second")])
        self.browser = dict(native, implementations=native["implementations"][:1])
        self.commit = "a" * 40
        self.repo = "Project-Shinkirou/demo"
        tag = "1.0.0-shinki-2"
        self.tag = tag

        def source(path):
            self.assertEqual(path, f"repos/{self.repo}/contents/.shinki/runtime.json?ref={self.commit}")
            return dict(content=base64.b64encode(json.dumps(native).encode()))

        def web_source(repo, commit, descriptor):
            self.assertEqual((repo, commit, descriptor), (self.repo, self.commit, native))
            return self.browser

        def runtime_for_target(spec, target):
            return dict(spec, target=target,
                        android_context="required" if target.endswith("-android") else "optional")

        self.refresh = SimpleNamespace(tagged_commit=lambda repo, tag: self.commit,
            github=source, web_runtime_source=web_source, runtime_for_target=runtime_for_target)
        self.rows = [dict(plugin_id="demo", repo="https://github.com/" + self.repo,
            identity=dict(adapter=dict(commit=self.commit)), version="snapshot", abi="v4",
            platform=platform, runtime=runtime_for_target(spec, target)) for platform, target, spec in [
                ("web-wasm32", "wasm32-unknown-unknown", self.browser),
                ("android-aarch64", "aarch64-linux-android", native),
                ("linux-x86_64", "x86_64-unknown-linux-gnu", native)]]
        self.platforms = ("ios-aarch64", "ohos-aarch64")
        assets = [dict(name=f"shinki-emu-core-demo-snapshot-{p}.zip", digest="sha256:" + "f" * 64)
                  for p in self.platforms]
        self.assembly = dict(demo=dict(repo=self.rows[0]["repo"], tag=tag, assets=assets))
        self.release = dict(assets=[dict(a, state="uploaded") for a in assets])

    def check(self):
        kit = SimpleNamespace(MAX_MANIFEST=1024 * 1024, decode_json=json.loads)
        with patch.dict(sys.modules, {"stage_core": kit}):
            check_sources(self.refresh, self.repo, self.tag, self.rows, self.release,
                          self.assembly, self.platforms, self.tag)

    def test_source_and_mobile_inputs(self):
        self.check()
        for index in (0, 1, 2):
            original = self.rows[index]
            self.rows[index] = dict(original, runtime=dict(original["runtime"], implementations=[]))
            with self.assertRaisesRegex(ValueError, "runtime differs"):
                self.check()
            self.rows[index] = original
        with (patch.object(self.refresh, "tagged_commit", return_value="b" * 40),
              patch.object(self.refresh, "github", return_value={"content": "e30="}),
              patch.object(self.refresh, "web_runtime_source", return_value=self.browser)):
            with self.assertRaisesRegex(ValueError, "adapter commit"):
                self.check()
        for platform in self.platforms:
            release = copy.deepcopy(self.release)
            release["assets"] = [a for a in release["assets"] if platform not in a["name"]]
            with patch.object(self, "release", release):
                with self.assertRaisesRegex(ValueError, "signed inputs"):
                    self.check()
        self.assembly["demo"]["assets"][0]["digest"] = "sha256:" + "e" * 64
        with self.assertRaisesRegex(ValueError, "signed inputs"):
            self.check()

    def test_mirror_matches_both_manifests(self):
        with tempfile.TemporaryDirectory() as folder:
            mirror = Path(folder) / "core.zip"
            row = self.rows[0]

            def inspect(implementations, catalog):
                with ZipFile(mirror, "w") as package:
                    package.writestr("core.json", json.dumps(row))
                    package.writestr("web.json", json.dumps(dict(
                        plugin_id="demo", target=row["runtime"]["target"], implementations=implementations)))
                digest = hashlib.sha256(mirror.read_bytes()).hexdigest()
                check_mirror(mirror, dict(catalog, sha256=digest, size=mirror.stat().st_size),
                             dict(sha256=digest, web_implementations=self.browser["implementations"],
                                  commit=self.commit))
            inspect(self.browser["implementations"], row)
            with self.assertRaisesRegex(ValueError, "implementations"):
                inspect(self.rows[1]["runtime"]["implementations"], row)
            with self.assertRaisesRegex(ValueError, "catalog"):
                inspect(self.browser["implementations"], self.rows[1])


if __name__ == "__main__":
    unittest.main()
