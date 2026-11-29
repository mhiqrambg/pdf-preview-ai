# Changelog

All notable changes to PDF Preview are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.3] - 2026-11-29

### Added

- PDF annotations saved per document: select text to highlight, underline, or strike it out, pin a sticky note to a page, draw freehand, and remove what you drew.
- Highlight colors: yellow, green, blue, pink, or orange. The last color stays selected and the Extracts tab shows each extract's color.
- **Extracts** tab listing everything you marked, oldest page first, with an editable title, the marked text, a page jump, and copy.
- **Notes** tab: private notes per document, each linked to the page it was written on, with bold, italic, bullets and checklists, saved as you type.
- A floating annotation toolbar over the page: sticky note, draw and remove as icon-only buttons with tooltips, in light and dark.
- Page thumbnails beside the page: one per page, drawn only as they scroll into view, marking the page in view and jumping to the page you click. The panel resizes between 200 and 320 points and remembers its width.

### Changed

- The reader is now a three-column workspace: page thumbnails, the page, and the assistant. Both side panels collapse from the reader's own buttons, and below 780 points they slide over the page instead of squeezing it.
- The annotation toolbar and reader bar share one 48-point header line.

## [0.0.2] - 2026-11-28

### Fixed

- Dropping a PDF no longer leaves the "Drop PDF to open" overlay over the opened document. Dragging a non-PDF no longer churns the viewer.

### Changed

- Releases are driven by `v<version>` tags pushed from `standalone/scripts/release.sh`; GitHub Actions builds the universal app and attaches the zip, checksum and disk image.
- README shows screenshots of the reader, selection toolbar, settings and empty state.

## [0.0.1] - 2026-11-28

### Added

- Native macOS app (AppKit) with its own windows, tabs, menus and sandboxed read-only document access.
- PDF.js rendering in a `WKWebView` with a HiDPI canvas, selectable text layer, in-document find and area image selection.
- AI sidebar with per-document chat sessions, revert and attachments, served through an OpenAI-compatible endpoint.
- Multi-PDF context: several open documents can be attached to one conversation.
- Settings for endpoint, model, language and appearance, with an English and Indonesian interface.
- Tag-driven GitHub Actions release workflow that builds an unsigned universal zip, checksum and disk image, plus a Homebrew cask for installation.

[0.0.2]: https://github.com/mhiqrambg/pdf-preview-ai/releases/tag/v0.0.2
[0.0.1]: https://github.com/mhiqrambg/pdf-preview-ai/releases/tag/v0.0.1
