# Native Host Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the native host, project configuration, and packaging with a new implementation in `standalone/`.

**Architecture:** The existing viewer remains the web surface. A new AppKit app connects it to a resource router, window/document registry, toolbar, and native streaming transport. Packaging consumes only this new host plus explicitly recorded resources.

**Tech Stack:** Swift, AppKit, WebKit, PDFKit, Foundation, Xcode, Bash, GitHub Actions.

**Spec:** `docs/rebuild-design.md`

## Global Constraints

- Minimum macOS `15.0`; app `PDF Preview`; scheme `pdf-preview-ai`.
- Release bundle `dev.mibp.pdfpreviewai`; Debug `dev.mibp.pdfpreviewai.dev`.
- Preserve `pdf-preview://app` and the viewer's bridge contract.
- No copying old native implementation, project settings blocks, or packaging scripts.
- No new runtime dependencies, signing identity, notarization, or updater.
- Preserve old files, viewer storage, owned artwork, and applicable notices.
- No commit, push, remote change, tag, release, or tap publication.
- Keep all new implementation under `standalone/`; update only planning/provenance documentation outside it.

## Review Focus

- Encoded path traversal must not expose arbitrary local files.
- Late network/scheme callbacks must not touch closed windows.
- Switching/opening documents must not overwrite another document's chat identity.
- Missing/locked/scanned PDFs must preserve existing error/password workflows.
- Release archives must contain the new host and required notices, not old binaries.

---

### Task 1: Resource and bridge policies

**Files:**
- Create: `standalone/native/HostPolicy.swift`
- Create: `standalone/Package.swift`
- Create: `standalone/tests/HostPolicyTests.swift`
- Create: `standalone/bridge-contract.md`

**Interfaces:**
- Consumes: public JS contracts in `main.ts`, `nativeTransport.ts`, and the design.
- Produces: `HostPolicy.resourcePath(for: URL) -> String?`,
  `HostPolicy.acceptsFrame(url: URL?, isMainFrame: Bool) -> Bool`,
  `HostPolicy.validPDF(_ data: Data) -> Bool`,
  `HostPolicy.validRequest(url: URL, method: String, body: Data?) -> Bool`.
- The SwiftPM policy target compiles only `HostPolicy.swift`, not AppKit startup.

- [ ] Add policy tests first: reject foreign origins/subframes, raw/encoded/double-encoded traversal, unknown assets, non-HTTP(S) endpoints, unsupported methods, oversized bodies, and invalid PDF signatures; accept explicit assets, valid PDFs and localhost endpoints.
- [ ] Run `swift test --package-path standalone`; verify failures are missing policy implementation, not test setup.
- [ ] Implement allowlisted routing and validation using Foundation without copying old validators.
- [ ] Re-run policy tests; all assertions pass.
- [ ] Record bridge message shapes, response ordering, text truncation at 60,000 characters, and window teardown behavior.

### Task 2: Native host and fresh Xcode application

**Files:**
- Create: `standalone/native/AppMain.swift`
- Create: `standalone/native/DocumentHub.swift`
- Create: `standalone/native/ReaderWindow.swift`
- Create: `standalone/native/ViewerBridge.swift`
- Create: `standalone/native/ResourceRouter.swift`
- Create: `standalone/native/HTTPStream.swift`
- Create: `standalone/native/Language.swift`
- Create: `standalone/Info.plist`, `standalone/Version.xcconfig`,
  `standalone/App.entitlements`
- Create: `standalone/pdf-preview-ai.xcodeproj/project.pbxproj`
- Create: `standalone/pdf-preview-ai.xcodeproj/xcshareddata/xcschemes/pdf-preview-ai.xcscheme`
- Create: `standalone/Assets.xcassets/` with fresh asset metadata and owned artwork
- Create: `standalone/scripts/sync-resources.sh`
- Create: `standalone/tests/BridgeLifecycleTests.swift`

**Interfaces:**
- Consumes: Task 1 policies, `bridge-contract.md`, the approved viewer bundle and owned PNGs.
- Produces: independently buildable `PDF Preview.app`; source paths reference only `standalone/native/`.
- `DocumentHub` owns document IDs/windows; `ReaderWindow` owns toolbar and web view;
  `ViewerBridge` owns handler registrations and teardown; `HTTPStream` owns task cancellation.
- Native UI strings support English and Indonesian with a system preference.

- [ ] Add lifecycle regression checks: closing twice is safe; callbacks after close are ignored; document IDs distinguish PDFs with identical filenames; unsupported bridge input produces no privileged action.
- [ ] Build the startup/window/document shell, then the bridge/router/transport against the documented JS contract. Reuse Apple APIs and required protocol signatures, not old method bodies.
- [ ] Generate a fresh minimal Xcode project/scheme with new objects; configure unsigned builds and PDF document metadata. Do not copy the previous project file.
- [ ] Implement resource synchronization with an explicit copied-file manifest; preserve third-party license/notice files and report missing ones instead of silently dropping them.
- [ ] Build using `xcodebuild -project standalone/pdf-preview-ai.xcodeproj -scheme pdf-preview-ai -configuration Release CODE_SIGNING_ALLOWED=NO build`; require `BUILD SUCCEEDED`.
- [ ] Run policy/lifecycle checks and viewer `npm run typecheck`/`npm run build` with `--prefix scripts/pdf-viewer-bundle`.
- [ ] Verify open/recent/tabs, find, page/zoom, password/cancel, settings/language, AI streaming/stop, two-document context, printing, and close-during-stream in an isolated UI environment. Record unverified items explicitly.

### Task 3: Independent archive and release packaging

**Files:**
- Create: `standalone/scripts/archive.sh`
- Create: `standalone/scripts/release.sh`
- Create: `standalone/scripts/rollback-release.sh`
- Create: `standalone/distribution/release.yml`
- Create: `standalone/distribution/pdf-preview-ai.rb`
- Create: `standalone/tests/packaging-check.sh`
- Create: `standalone/README.md`
- Modify: `docs/provenance.md`

**Interfaces:**
- Consumes: Task 2 project and resource manifest.
- Produces: `PDF-Preview-ai.zip` containing `PDF Preview.app/`, a printed actual SHA-256, and publication templates.
- Workflow/cask templates live under `distribution/` until migration/publication is authorized.

- [ ] Write fixture-based checks before helpers: absent app, stale version, dirty tree, wrong remote, failed network query, already-existing tag, and missing checksum must not report success or perform destructive remote actions.
- [ ] Implement archive/release/rollback flows from requirements; version comes from the new xcconfig, repository destinations are exact, network failures are not treated as absence.
- [ ] Create an unsigned workflow template and version-specific cask template. Do not use an all-zero digest or claim the template is installable before publishing.
- [ ] Run `bash -n`, fixture checks, YAML/Ruby/plist validation, and a real archive build. Inspect zip paths, actual checksum, executable metadata and notice inclusion.
- [ ] Document build/run/archive instructions and the exact source of reused viewer/artwork resources. Record that the implementation is not a legal clean-room certification.
- [ ] Review the complete diff, confirm the old tree is intact, and report feature parity, checks, remaining license uncertainties, and publication prerequisites. Do not commit or push.
