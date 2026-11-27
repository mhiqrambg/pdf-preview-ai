# PDF Preview — agent guide

A macOS PDF reader with an integrated OpenAI-compatible assistant. AppKit host, sandboxed, PDF.js viewer in a `WKWebView`, viewer written in strict TypeScript. Built unsigned by GitHub Actions, distributed as a GitHub release zip and a Homebrew cask.

## Project facts

| Thing             | Value                                                       |
| ----------------- | ----------------------------------------------------------- |
| Bundle id         | `dev.mibp.pdfpreviewai` (Debug: `dev.mibp.pdfpreviewai.dev`) |
| Product name      | `PDF Preview`                                               |
| Scheme            | `pdf-preview-ai`                                            |
| Min macOS         | 15.0                                                        |
| Sandboxed         | entitlement present; unsigned build does not enforce it      |
| Auto-updater      | none — download updates from GitHub releases                |
| Distribution      | GitHub Actions + GitHub Release zip + Homebrew cask          |

Version is managed centrally in `standalone/Version.xcconfig` (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`).

## Architecture

- `standalone/native/AppMain.swift` — programmatic `NSApplication` lifecycle and menus.
- `standalone/native/DocumentHub.swift` and `ReaderWindow.swift` — read-only `PDFDocument`, its controller, and the native window/tab host.
- `standalone/native/ResourceRouter.swift` — serves `pdf-preview://app/*` (allowlisted bundle assets) and `pdf-preview://document/current.pdf`; `ReaderWindow` hosts the `WKWebView`.
- `standalone/native/HTTPStream.swift` — CORS fallback: streams `URLSession` bytes back to the page. `aiClient.ts` stays the only SSE parser.
- `standalone/native/ViewerBridge.swift`, `HostPolicy.swift`, `Language.swift` — page bridge, host validation, and native translations.
- `scripts/pdf-viewer-bundle/src/` — the viewer: `pdfLoader.ts` (PDF.js lifecycle, HiDPI canvas, TextLayer), `find.ts` (in-document search), `imageSelection.ts` (area capture), `selectionPopover.ts`, `aiClient.ts`, `settings.ts`, `settingsView.ts`, `sidebar.ts`, `chatRenderer.ts`, `main.ts` (page-to-native bridge for the toolbar).
- `scripts/pdf-viewer-bundle/build.mjs` writes `pdf-preview-ai/PDFViewer/` (`index.html`, `pdf-viewer.js`, `pdf-viewer.css`, `pdf.worker.min.mjs`, `assets/`). Run `bash standalone/scripts/sync-resources.sh` afterwards to copy that output into the prepared `standalone/Viewer/`, which is what the Xcode project bundles. Both are checked in.
- The empty-state illustration is the Icons8 asset locked in `icons8.json` (Concept style). Native toolbar glyphs are SF Symbols; the page has no header of its own.

The web viewer is the product surface. Swift is the host: windows, tabs, menus, sandbox, and the network fallback.

## While iterating: build and run, no tests

During iteration, verify PDF Preview by building and launching the app.
Run test suites when requested or before opening a PR, not after each edit.
For review fixes, build before pushing; CI then runs the tests. Address any
failing checks in the next push.

When you do run tests before the PR step, run only what covers the code you changed:

```bash
npm test --prefix scripts/pdf-viewer-bundle -- --run src/aiClient.test.ts
swift test --package-path standalone --filter HostPolicyTests
```

`--filter` takes a regular expression over `Class/testName`. The full suites
(`npm test --prefix scripts/pdf-viewer-bundle`, `swift test --package-path standalone`,
`bash standalone/tests/packaging-check.sh`) run once, before opening the PR.

A viewer change is not finished until `npm run typecheck --prefix scripts/pdf-viewer-bundle`
and `npm run build --prefix scripts/pdf-viewer-bundle` pass, and
`bash standalone/scripts/sync-resources.sh` has refreshed `standalone/Viewer/` —
the app loads the prepared bundle, not the sources.

To check the app on screen without taking over your screen, mouse, or focus,
run it on a separate display or a hidden virtual display.

## Keep documentation current

Update README claims, fixtures, and explanatory comments in the same commit
as the PDF or assistant behavior they describe. Check document sharing,
storage limits, rendering, and installation instructions against the current
implementation. Incorrect descriptions can hide regressions or make working
features look broken.

Search for descriptions affected by a change:

```bash
grep -rn "<the behaviour you changed>" README.md standalone/ scripts/ docs/
```

## User-facing text

The app has no `.strings` bundles: every string lives in the viewer
(`scripts/pdf-viewer-bundle/src/index.html`, `sidebar.ts`, `settingsView.ts`,
`settings.ts`, `main.ts`) with its translations in `scripts/pdf-viewer-bundle/src/i18n.ts`,
and in the native menus/toolbar with translations in `standalone/native/Language.swift`. A new
string needs both languages: the `i18n.ts` table is typed, so TypeScript flags a key
that lacks `id`. Write plain language that says what happened and what to do next,
and keep it short enough for a 280-point sidebar.

## Signing & distribution

This project has no Apple Developer Team ID and no signing identity. Both Debug
and Release builds use `CODE_SIGN_IDENTITY = "-"`, `CODE_SIGN_STYLE = Manual`,
and `DEVELOPMENT_TEAM = ""`. Do not add a personal team automatically: Xcode
can rewrite `DEVELOPMENT_TEAM` on save. Check `git diff` on
`standalone/pdf-preview-ai.xcodeproj/project.pbxproj` before committing.

The entitlements keep the network client permission for the AI endpoint; no
other entitlement was broadened.

A release PR must update both `MARKETING_VERSION` and
`CURRENT_PROJECT_VERSION` in `standalone/Version.xcconfig` and the matching `CHANGELOG.md`
entry. Run `bash standalone/scripts/release.sh` to push the `v<version>` tag;
`.github/workflows/release.yml` verifies it, builds an unsigned universal app, and
attaches the zip, checksum and disk image to the GitHub release.
`standalone/scripts/rollback-release.sh <version> --yes` removes the release and tag. The
Homebrew cask template is `standalone/distribution/pdf-preview-ai.rb`; it points at
`mhiqrambg/pdf-preview-ai`. Publication is blocked until the Icons8 illustration
permission is resolved; see `standalone/Notices/RESOURCE-NOTES.md`.

## Release references

- The app has no auto-updater: updates are manual downloads from GitHub releases.
- The bundle id is `dev.mibp.pdfpreviewai` (Debug adds `.dev`). `standalone/Info.plist` and `standalone/App.entitlements` carry no app-group identifier.
- The canonical repository is `https://github.com/mhiqrambg/pdf-preview-ai`.

## Common Xcode tasks
```bash
xcodebuild -project standalone/pdf-preview-ai.xcodeproj -scheme pdf-preview-ai -configuration Debug build
```
The build needs no extra toolchain: PDF.js, KaTeX, marked, DOMPurify, and the
icons are all bundled in `standalone/Viewer/` and `standalone/Notices/`.
