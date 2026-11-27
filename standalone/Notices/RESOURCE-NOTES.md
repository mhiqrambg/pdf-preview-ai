# Resource provenance and unresolved permissions

`resource-manifest.json` records copied bytes, sources, SHA-256 digests and icon
transformations. Run `bash standalone/scripts/sync-resources.sh` from the checkout.
It fails if a required dependency notice or resource is missing. The old viewer
output is copied, never rewritten.

The native implementation is new; the viewer and its dependencies are reused.
PROJECT-LICENSE preserves existing notices, not a declaration of independent
authorship for reused material.

PDF.js Apache 2.0, DOMPurify Apache 2.0/MPL 2.0, marked MIT, and KaTeX MIT
license texts are copied from the installed packages. PDF.js CMap, standard-font,
ICC and wasm license texts are also preserved conservatively. No additional
CMap/font/wasm binaries are added to the finite viewer resource allowlist.
KaTeX fonts are embedded by the existing CSS bundle. Their actual installed
TTF name-table fields 0/13/14 identify Design Science and Khan Academy copyrights,
reserved KaTeX font names, and SIL OFL 1.1, separately from KaTeX's MIT code license.
`katex/FONT-NOTICES.txt` preserves those metadata texts per font.
`katex/OFL-1.1.txt` contains the complete license terms from
https://openfontlicense.org/documents/OFL.txt (retrieved 2026-11-28), excluding
the site's example copyright header. The sync checks for those font declarations
and records their input hashes. It does not download anything.

The maintainer-owned AppIcon Light and Dark PNGs and AppLogo light/dark PNGs
are preserved. Conventional macOS icon slots are freshly rendered with `sips`
from AppIcon Light. AppLogo remains appearance-aware; the dark icon master is
kept in Artwork for provenance rather than assigned unsupported icon slots.

**Distribution blocker:** the reused empty-document illustration is an Icons8
asset. Its permission/attribution status remains unresolved. Keeping the bytes
prevents a visual regression; it does not establish a right to redistribute.
