# Reviewed Web Manager promotion

No pin means no deployment of the separate Manager. The experimental player
remains at /shinkiemu/play/. Never copy its feed into this build.

1. Review a successful Web Manager package dispatch from ShinkiEMU main.
   Download manager-web and verify the inner ZIP against its receipt and the
   Verify Web ZIP job name. Branch previews and native tags are ineligible.
2. Rebuild every producer from its public main commit and public dependency
   revisions without local overrides. Compare the ZIP digests. Verify query,
   rendering, normal exit, switching without reload and rollback in a browser
   against this exact Manager and feed. Reject a timeout or crash recovery.
3. In a reviewed portal PR, start build/manager-web.json with the receipt
   (commit, tag, sha256). Add numeric run_id, nonempty cores and
   acceptance_sha256. Each core record contains repo (organization-relative
   name), commit, dependencies (repository names mapped to full SHAs), sha256,
   rebuild_sha256 and session ("finished"). Under build/web/ include the
   exact ZIPs named by lowercase SHA-256 plus .zip and acceptance.json.
   The latter contains manager (receipt plus run_id), identical cores, switch
   and rollback ("passed"), and evidence referencing the reviewed build and
   browser logs. Pin its exact byte digest as acceptance_sha256.
4. Reviewers must verify the evidence. The script checks receipt consistency,
   public main ancestry, Manager run identity and ZIP contents. It cannot run
   independent producer rebuilds or attest browser logs. No example pin or
   binary is committed here. Budget for repository size before adopting this
   storage option. The portal checkout must contain actual ZIPs, not pointers.
5. The normal Pages checks and deployment approval still apply. The new
   directory is /shinkiemu/manager/<commit>/ and contains its own v2 feed.
   Revert the entire promotion PR to roll back the files, including evidence.
   Verify access to old public jobs and commits before promotion. Unavailable
   records stop staging. Reverting never restores browser storage. Check source
   selection with returning profiles before each subsequent same-layout cut.

Run python3 scripts/test-stage-manager.py for offline synthetic contract tests.
