# Releasing

SQLittle releases from this repo as `v<version>`: one GitHub release holds
every platform's files and the update `manifest.json`. Installed copies find
it at `releases/latest/download/manifest.json` (tinyjs.json `update.url`).

1. Bump `version` in `tinyjs.json`, commit, push to `main`.
2. Linux and Windows: run the **release** workflow (Actions → release → Run
   workflow, or `gh workflow run release.yml -f tinyjs_tag=v0.78.0`). It
   builds Linux x86_64 + arm64 in an ubuntu:22.04 container (glibc 2.35
   floor) and Windows x64 (smoke-tested), and uploads them to a **draft**
   release `v<version>`.
3. macOS, on the Mac (needs `TINYJS_SIGN_IDENTITY` and
   `TINYJS_NOTARY_PROFILE`):

   ```sh
   sh scripts/release-mac.sh            # arm64 and x86_64, notarized and stapled
   gh release upload v<version> release/sqlittle-<version>-macos-*
   ```

   The script clears other versions' builds out of `release/` before it
   starts, so only this version's four files are there.

4. Write the release notes on the draft (they're shown in the app's update
   banner), check it has all seven files (2 Linux, 1 Windows, 2 dmg + 2 zip
   for macOS), then publish it: `gh release edit v<version> --draft=false`.
5. Auto-update: `node scripts/release-manifest.mjs`. It hashes the update
   archives on the release, uploads one `manifest.json` covering every
   platform, and checks each url answers. Until this runs, installed apps
   see no update.
6. Docs: `sh scripts/publish-docs.sh`. It builds the user guide (`guide/`,
   VitePress) and pushes it to `../tarwin-apps-microsites` (or `MICROSITE`)
   at `sqlittle/docs/`, so apps.tarwin.art/sqlittle/docs/ matches this
   version. Help › SQLittle Help opens it. The microsite must have no
   uncommitted changes. Update the guide for anything new first: preview with
   `npm run docs:dev`.
   Do this before step 7: the microsite's page must be live, because
   Shelf's entry links to it and shelf.mjs checks every link answers.
7. Shelf and old installs: `node scripts/shelf.mjs`. It needs
   `../tinyjsapp-examples` (or `EXAMPLES`) on `main` with no uncommitted
   changes. It copies the release's files to a `sqlittle-v<version>` release
   there (Shelf only downloads from that repo), writes SQLittle's catalog
   entry marked `external`, and copies this release's `manifest.json` over
   `_builds/sqlittle/manifest.json` there: every copy up to 0.1.8 checks that
   address, so this is how they update. Never delete that file.

## Screenshots

`sh scripts/screenshots.sh` runs the app on a fresh sample database and
captures each screen (the tour is `src/lib/tour.ts`; it uses an in-memory
store, so your own recents and settings are untouched). Then
`sh scripts/web-shots.sh` writes the guide's WebPs and refreshes the
microsite's. Needs Screen Recording permission for the terminal, and no
other `tinyjs dev` of SQLittle running. Commit both repos.

The first release from here must be newer than 0.1.8 (the Windows build in
the old manifest), or old installs see nothing to update to.
