# Changelog

All notable changes to PDF Preview are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
