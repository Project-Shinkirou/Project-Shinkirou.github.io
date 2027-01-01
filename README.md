# Stable Web Manager

All public play buttons open /shinkiemu/manager/stable/. The release ZIP
ships without cores. Users manage installs from the verified v3 catalog.
For each Web promotion, update `build/stable-manager.json` with the published
Web release ID, tag, source commit, and both Web asset IDs, sizes and digests.
When Web ships separately, set `native_tag` to the reviewed native release
and pin `ShinkiEMU-Web-Manager-<tag>.zip` with `manager-web.json`. For example,
native 1.0.0 and Web 1.0.1 use `native_tag: "1.0.0"` and `tag: "1.0.1"`.
Combined releases omit `native_tag` and retain the original Web archive name.
Desktop and mobile downloads follow the latest release with native packages.
Check a fresh profile, manual install, launch, exit and removal before deploying.
Pages checks the paired receipt and every Web mirror before publication.
To roll back, restore a reviewed source and asset pair with its matching site inputs.

The experimental /shinkiemu/play/ and commit-specific links are preserved
for bookmarks. Their review records only cover the historical pairs.

# Archived Web Manager promotion

With no pin, Pages keeps the current experimental /shinkiemu/play/ untouched.
The Web cut has no Git tag and creates no desktop or mobile release.

## Record the build before Actions retention expires

1. Run Web Manager package from reviewed ShinkiEMU main with the exact SHA.
   Download manager-web. Compare the inner ZIP with manager-web.json and
   the Verify Web ZIP job digest. Add the numeric run_id to a copy of the
   receipt. Run python3 scripts/stage-manager.py receipt.json --freeze.
   This checks public main ancestry, workflow, event, success and ZIP digest.
2. Review the emitted JSON against the live run and commit it through an
   approved ShinkiEMU main PR at build/web-receipts/<source-commit>.json.
   Use the resulting full main commit as receipt_commit. This small reviewed
   record is the trust anchor for rebuilding the site after run expiration.
   No automatic trust is given to PR builds.

## Preserve and review the complete pair

Use approved published GitHub release assets in Project-Shinkirou
outside the Manager repository. Use each registered producer's own tagged
Release for its cores. Pages mirrors the verified ZIP bytes under their digest
for same-origin browser downloads. The Manager asset host needs separate approval.
If no such location has been approved, stop. Preserve each original ZIP. The immutable flag is optional. The reviewed tag, release ID, asset ID, byte count and SHA-256 must match before and after download.
A reference named asset has repo (repository name), release_id and asset_id
(positive integers). Never commit ZIPs to the portal or pin Actions URLs.

Independently rebuild every producer using public default-branch revisions with no
local overrides. Check ABI query, rendering, normal exit, switching without
reload and rollback on the exact pair. A timeout or crash recovery fails.
The reviewers must verify these logs. The staging script checks the records
and archives, and cannot attest the underlying browser or rebuild evidence.

Submit two small files through a reviewed portal PR.

* build/manager-web.json contains commit, tag (web-<commit>), sha256, run_id,
  receipt_commit, asset, a nonempty cores array and acceptance_sha256.
  Each core has repo, commit, asset, dependencies (public repository names
  mapped to full SHAs), sha256, rebuild_sha256 and session ("finished").
  Specify branch when the producer default differs from main. Cover every Web
  archive in the selected v3 snapshot. The acceptance record cannot add a core.
* build/web/acceptance.json contains manager (the first six fields), identical
  cores, switch and rollback ("passed") and evidence referencing the reviewed
  logs. Pin its exact byte digest in acceptance_sha256.

Pages retains its normal main build and deployment approval. The separate
path /shinkiemu/manager/<commit>/ reads the same /data/shinkiemu/v3/ index as
native clients. The historical /shinkiemu/play/v2/ and /data/shinkiemu/v2/
trees stay separate. Roll back the Manager pin together with the reviewed
metadata revision and acceptance record. Verify prior digest-pinned assets remain
readable before any change. Missing sources or bytes stop staging. Returning
profiles retain browser storage, so test saved sources across same-layout cuts.

Run python3 scripts/test-stage-manager.py for synthetic offline contract tests.

## Web implementation subsets

A multi-engine producer may ship a smaller browser build under the same release tag.
Keep the full native list in `.shinki/runtime.json` and declare the nonempty proper
subset in `.shinki/web-runtime.json`. The tagged descriptors must agree on display
name and Android policy. Every browser plugin and family pair must occur in the
native list. Only the reviewed implementations receive a Web label.

Run `node scripts/web-subset-pin.ts path/to/v3/cores.json PACKAGE TAG` against
the verified catalog. Review the printed `web_implementations` and
`native_implementations_sha256` before updating `build/web-producers.json`.
The digest covers UTF-8 JSON of the ordered array of `[plugin_id, family_id]`
pairs without whitespace. Web pins list standalone targets only. Record signed
iOS and OpenHarmony inputs separately in `build/assembly-producers.json` using
the same tag and source-derived version. Run `python3 scripts/test-web-subset.py`
and `npm test` to check both staging and presentation rules.

## Pages deployment

Pushes reuse the prepared snapshot for matching product revisions, Manager tag,
portal tooling and UTC day. The verified v3 mirrors are keyed separately by
metadata revision and staging code. On a miss, Pages compares reviewed records
against GitHub release assets, downloads Web ZIPs and checks their hashes.
Pre-CoreKit releases retain their original package checks. The prebuild checks
the index and Web bytes again even on cache hits.

Run Deploy portal manually with **audit** enabled for fresh product inputs,
full CoreKit package verification, Astro checks, portal tests and live-site
verification. This workflow publishes the resulting site.
