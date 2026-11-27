# Standalone PDF Preview rebuild

Independent AppKit host for the existing PDF.js viewer. Requires macOS 15+ and
Xcode with the macOS SDK and `python3` for packaging/resource checks. The fixture
suite also uses the system Ruby. Version: `0.0.1`, build `1`, from `Version.xcconfig`.
No Apple team, signing identity, notarization, updater, or new runtime dependency.
Release archives are unsigned; the sandbox entitlement alone does not establish
an enforced sandbox in an unsigned build.

## Build and run

From the repository root:

```bash
xcodebuild -project standalone/pdf-preview-ai.xcodeproj \
  -scheme pdf-preview-ai -configuration Debug \
  -derivedDataPath "$TMPDIR/pdf-preview-build" CODE_SIGNING_ALLOWED=NO build
open "$TMPDIR/pdf-preview-build/Build/Products/Debug/PDF Preview.app"
swift test --package-path standalone
bash standalone/tests/packaging-check.sh
```

Do not run interactive UI checks on the maintainer's active display. Use an
isolated/virtual display. Packaging tests use mocked `git`, `gh`, `xcodebuild`,
and `lipo`; they never publish, push, tag, or delete real remote objects.

The ‹ › buttons beside Find move between search results and are unavailable
until there is more than one match. The sparkle at the far right opens or
closes the AI sidebar without changing the selected model.
The book button beside Open toggles a warm sepia tint on the PDF pages.
It does not change the document file, printing, or images shared with AI.

The bundle includes Light and Dark icon variants for macOS versions and
system views that support appearance-aware icons. The running app also uses
the dark artwork in the Dock and About panel in macOS Dark Mode. Older
system views may still use the default icon.

## Prepare resources

Prepared `Viewer/`, `Notices/`, and `Assets.xcassets/` are inputs to the fresh
Xcode project. The archive script does not invoke old native code, root packaging,
or resource sync. It can build using only these prepared standalone inputs.

To deliberately refresh them in a full development checkout, use:

```bash
bash standalone/scripts/sync-resources.sh
```

That existing sync reads the approved sibling viewer output from
`pdf-preview-ai/PDFViewer/`, dependency notices and KaTeX TTF font metadata from
`scripts/pdf-viewer-bundle/node_modules/`, and the existing project `LICENSE`.
It copies the owned light/dark AppLogo PNGs from
`pdf-preview-ai/Assets.xcassets/AppLogo.imageset/`, rasterizes conventional icon
slots from `pdf-preview-ai/AppIcon.icon/Assets/AppIcon Light.png`, and preserves
the dark master in `Artwork/`. No old Swift/project/packaging implementation is
used by this rebuild.

`Notices/resource-manifest.json` is the exact source/output/hash inventory.
All prepared viewer files, dependency/license texts, extracted font notices,
the inventory itself, and `RESOURCE-NOTES.md` are checked byte-for-byte inside
the built app. Asset-catalog PNGs are compiled by Xcode. The dark icon master
remains a source/provenance artifact, not a separate bundled viewer resource.

## Archive locally

Choose a fresh output directory, preferably outside the checkout:

```bash
bash standalone/scripts/archive.sh "$TMPDIR/pdf-preview-package"
cd "$TMPDIR/pdf-preview-package"
shasum -a 256 -c PDF-Preview-ai.zip.sha256
unzip -l PDF-Preview-ai.zip
hdiutil attach PDF-Preview-ai.dmg
```

The script archives only `standalone/pdf-preview-ai.xcodeproj` in a fresh temporary
build directory, with both arm64 and x86_64 and signing disabled. It validates
the actual executable, Release identifier `dev.mibp.pdfpreviewai`, version/build,
minimum OS, prepared resource hashes, and complete bundled viewer/notices before
creating `PDF-Preview-ai.zip` and `PDF-Preview-ai.dmg` (the app plus an
`Applications` link). The zip's only root is `PDF Preview.app/`. It prints the
actual SHA-256 and writes `PDF-Preview-ai.zip.sha256`. Existing output files are
rejected rather than reused. The helper does not require a clean checkout;
publication does.

## Publication templates, not an active distribution

**Distribution is blocked:** the Icons8 empty-document illustration's
redistribution/attribution permission is unresolved. Preserve its notices and
bytes, but obtain permission or an approved replacement before publication.
See `Notices/RESOURCE-NOTES.md`. This rebuild is not a legal clean-room
certification or a claim of complete manual UI parity. Storage migration,
printing, two-document interactions and full UI parity still require the
controller's separate acceptance checks.

`distribution/release.yml` is intentionally outside `.github/workflows/`.
`distribution/pdf-preview-ai.rb` is a version-pinned **template**, not an
installable cask. It raises on its recognizable checksum placeholder and on an
all-zero digest. There is no tap or install command to use yet.

After separate publication authorization and permission clearance:

1. Commit all intended standalone inputs. Set both version/build values for each
   release. Keep the cask version/tag aligned. Keep generated build/archive output
   outside the checkout. Review the old-tree migration separately.
2. Activate the workflow only in the canonical repository after reviewing its
   pinned checkout action, runner/Xcode availability and `contents: write` scope.
   It consumes committed prepared resources, not installed viewer dependencies.
3. `bash standalone/scripts/release.sh OUTPUT_DIRECTORY` requires a clean tree
   (including untracked files), the exact canonical fetch AND push origin, a
   successful authenticated release listing and remote-tag query, and no existing
   local/remote tag or release. It builds, checks the checksum, creates/pushes
   `vVERSION` to the explicit canonical HTTPS URL. It leaves publication to the
   authorized tag workflow, avoiding a race between local and CI publishers.
   Without an active workflow, use the next step explicitly to publish.
   `gh` and authenticated Git push access are prerequisites.
4. For a deliberate retry, `--existing-tag OUTPUT_DIRECTORY` requires both local
   and remote tags to resolve to HEAD, then creates/uploads the release. The
   workflow uses this mode on tag pushes; do not run a manual publisher
   concurrently with it.
   Successful paginated API listings distinguish a missing release from a failed
   authentication/network request. Upload uses `--clobber`: same-named assets are
   deleted before replacement and an upload failure can leave an asset absent.
   Errors stop the script; partial publication/tag state is not silently undone.
   Fix the cause and retry with a fresh output directory.
5. Download the real published zip, verify its SHA-256 against the generated
   checksum, replace the cask placeholder with that digest, and verify its
   version-pinned URL and minimum macOS before separately publishing a tap.
   Never substitute a guessed, empty or all-zero digest. No automatic updater.

Supported origin forms are exact HTTPS, `git@github.com:` SSH, and
`ssh://git@github.com/`, each with optional `.git`, for
`mhiqrambg/pdf-preview-ai` only. Multiple fetch/push destinations, lookalike hosts,
credentials, alternate paths and suffixes fail closed. Git mutations explicitly
target `https://github.com/mhiqrambg/pdf-preview-ai.git`, not a named remote.
Both release and rollback conservatively reject **all** effective Git
`url.*.insteadOf` and `url.*.pushInsteadOf` rules, even unrelated ones.
The check includes included configuration and all active config scopes, because
rewrites can redirect even the literal HTTPS destination despite an accepted
SSH origin. A configuration-query error aborts rather than implying no rules.
Use a configuration without URL rewrites for publication or rollback.

Rollback, also only after separate authorization:

```bash
bash standalone/scripts/rollback-release.sh VERSION --yes
```

It validates the clean tree and both destination directions, then successfully
queries releases and local/remote tags **before any deletion**. Already-absent
objects stay absent. Errors abort, including auth/network failures. Release,
remote-tag and local-tag deletion are separate operations; partial rollback is
possible and is reported as failure, not success. No forced tag replacement or
automatic destructive cleanup is performed by release.
