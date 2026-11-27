# Provenance review

This is a technical inventory, not a determination that upstream license
obligations no longer apply. A different product name, an orphan Git history,
different file hashes, and rewritten comments do not establish independent
authorship.

## Reference and scope

The original development base is commit
`df8d614db8439050bd2d46c16ad248e68765c5d2` of the upstream Markdown Preview
repository. Comparing only its latest release would miss earlier material.

On 2026-11-28, 37 current Swift and TypeScript source files were compared
against 311 source files from that base. The comparison found:

- No exact contiguous block of at least six lines containing three or more
  non-comment, non-import lines longer than 30 characters.
- Six matching lines of at least 70 characters: AppKit method signatures
  and an `NSDocumentController.openDocument` call.

These are screening criteria, not copyright thresholds. Renamed, reordered,
translated, or otherwise modified code may not be detected. This comparison
does not reconstruct how individual files were authored.

A follow-up source review checked fuzzy comment matches, identifier-normalized
blocks, token sequences, and distinctive strings. It found no concrete copied
distinctive algorithm, explanatory comment, or upstream-only behavior. Remaining
overlaps include read-only `NSDocument` scaffolding, AppKit web-view constraints,
string escaping, intersection-observer filtering, and a common display-math regex.
Those matches alone establish neither copying nor independent authorship.

## Cleanup and unresolved material

- Obsolete planning documents, sponsor assets, and product-specific tooling
  were removed in the earlier cleanup.
- Unused bookmark, Terminal automation, and filesystem-wide read exceptions
  were removed from app entitlements. Standard Apple entitlement keys are
  still needed for the PDF application.
- Unused updater keys were removed from `Info.plist`. `Version.xcconfig`
  now contains only version/build values, without an optional secrets include.
  `.gitignore` was reduced to rules for the current toolchain and local files.
- Inherited explanatory prose in `AGENTS.md` was replaced with concise
  PDF-specific guidance, preserving the verification and documentation rules.
  This removes copied wording, not the project's historical relationship.
- Four Swift test symlinks still targeted the removed `md-preview/` directory.
  They now point to the actual `pdf-preview-ai/` sources; all 11 Swift tests
  passed after this correction.
- This is not a clean-room implementation: the development process had access
  to the original repository.

## Asset and configuration findings

The maintainer confirmed that the artwork in
`pdf-preview-ai/AppIcon.icon/Assets/` is their own. Current AppLogo images
are byte-identical copies of those light/dark images, verified with SHA-256.
These four assets are retained as maintainer-supplied artwork:

- `pdf-preview-ai/AppIcon.icon/Assets/AppIcon Light.png`
- `pdf-preview-ai/AppIcon.icon/Assets/AppIcon Dark.png`
- `pdf-preview-ai/Assets.xcassets/AppLogo.imageset/AppLogo-light.png`
- `pdf-preview-ai/Assets.xcassets/AppLogo.imageset/AppLogo-dark.png`

`docs/app-icon.png` was regenerated from the maintainer-owned light icon using
`sips -z 256 256`, replacing the thumbnail whose derivation was uncertain.
The earlier claim that the AppLogo images came from upstream
`docs/logo-light.png` and `docs/logo-dark.png` was unsupported and is superseded
by the maintainer's clarification.

The Icon Composer `icon.json` is identical to the original and includes selected
layer, scale, shadow, and translucency settings. It has not been replaced.
This configuration is separate from the maintainer-supplied PNG artwork.
Changing it cosmetically would not establish independent authorship.

Workspace/catalog metadata and Swift test ignore rules also match the original.
The Xcode project retains original object identifiers and build settings.
These largely contain standard tool-generated structures; changing identifiers
or regenerating formatting is not proof of independent authorship.

The release/rollback scripts were re-authored against the release requirements,
including dirty-tree, version, and destination checks. They retain conventional
shell setup syntax. Their authors had already seen the earlier scripts, so this
work must not be described as a clean-room replacement or legal clearance.

The illustration entry in `icons8.json` sets `free_distribution` to `false`.
This metadata is not evidence of a valid distribution license. Confirm the
app's asset permissions separately; removing the starting repository's code
would not remove third-party asset obligations.

## Distribution

`LICENSE` carries both the Pluk and MIBP DEV copyright notices under the MIT
text, and `standalone/Notices/PROJECT-LICENSE` ships the same file. The legacy
`pdf-preview-ai/` tree remains derived from upstream, so the notice is required
for as long as that material is retained. Dependencies and external assets have
their own licenses regardless of this review.
Before claiming independence, resolve the origin and usage rights of retained
material or replace it with independently authored material and document
that replacement.

## Separate native rebuild

The maintainer authorized a new AppKit host, Xcode configuration and packaging
under `standalone/`; see `rebuild-design.md`, `rebuild-plan.md` and
`rebuild-progress.md`. The earlier app remains intact and is not the source
target for the rebuilt Xcode application.

The native implementers used the feature requirements, the viewer's public
JavaScript bridge, and Apple framework documentation, not the earlier Swift
implementation or project files. The rebuilt project has new source and
project configuration; its asset catalog is generated afresh from the
maintainer-owned artwork rather than the old Icon Composer settings.
This records the method used, not a legal clean-room certification.

The rebuild intentionally reuses the existing viewer output. Dependency,
font, and project notices are included with that output under
`standalone/Notices/`, with source/output hashes in `resource-manifest.json`.
The license notice set is not deleted as part of the native rewrite.

The host passed policy/lifecycle tests and a universal unsigned Release build.
Hidden integration checks exercised the actual viewer, including password
handling, navigation, language fallback and cross-document text sharing.
These checks do not establish foreground system-dialog behavior, installed
storage migration, macOS 15 runtime compatibility, or Icons8 distribution rights.

The rebuilt packaging scripts and inactive publication templates were authored
against the new project and resource inventory, without consulting the earlier
root packaging implementation. The first local archive is version `0.0.1`,
build `1`, and contains the universal executable, five viewer resources and
22 notice/inventory files. Archive checks include zip root/CRC, version,
identifier and resource-byte comparisons. The local archive is test evidence,
not a published release or a cask checksum.
