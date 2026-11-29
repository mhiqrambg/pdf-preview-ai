<h1 align="center">PDF Preview</h1>

<p align="center">
  <img src="docs/app-icon.png" width="128" alt="PDF Preview icon" />
</p>

<p align="center">
  A native macOS PDF reader with an OpenAI-compatible assistant beside the page.
</p>

<p align="center"><img alt="Platform" src="https://img.shields.io/badge/platform-macOS%2015%2B-blue" />&nbsp;<img alt="Swift" src="https://img.shields.io/badge/swift-6.0-orange" />&nbsp;<img alt="License" src="https://img.shields.io/badge/license-MIT-green" />&nbsp;<img alt="Latest release" src="https://img.shields.io/github/v/release/mhiqrambg/pdf-preview-ai" /></p>

---

> Open a PDF, select a paragraph, and ask what it means — without copying it into a browser tab.

## Screenshots

![PDF Preview answering a question beside an open, highlighted PDF](<docs/screenshot/Screenshot 2026-11-28 at 05.52.42.png>)

![Empty state with the Open a PDF illustration](<docs/screenshot/Screenshot 2026-11-28 at 06.16.11.png>)
![Selection toolbar with Explain, Summarize, ID, EN, and Ask about selection](<docs/screenshot/Screenshot 2026-11-28 at 06.16.53.png>)
![AI settings for Base URL, API key, model, language, theme, and chat history](<docs/screenshot/Screenshot 2026-11-28 at 06.17.22.png>)
![Assistant answering a question about the current page in a 500-page PDF](<docs/screenshot/Screenshot 2026-11-28 at 06.21.34.png>)

## Installation

Requires macOS 15 or later on Apple Silicon or Intel.

1. Open the [latest release](https://github.com/mhiqrambg/pdf-preview-ai/releases/latest).
2. Download `PDF-Preview-ai.dmg`.
3. Open the disk image and drag **PDF Preview** into **Applications**.
4. Remove the quarantine flag before opening it, because the app is unsigned and not notarized:

```sh
xattr -dr com.apple.quarantine "/Applications/PDF Preview.app"
```

5. Open **PDF Preview** from **Applications**.

If you skip step 4, macOS 15 blocks the first launch. You can still allow it:
open **System Settings → Privacy & Security**, scroll to **Security**, and click
**Open Anyway** next to the blocked PDF Preview prompt, then confirm. The
right-click **Open** shortcut from older macOS versions no longer works.

A zip download is also available: get `PDF-Preview-ai.zip`, unzip it, move
`PDF Preview.app` to Applications, and run the same `xattr` command before
opening it. To check the download, compare it with the published checksum:

```sh
shasum -a 256 -c PDF-Preview-ai.zip.sha256
```

Homebrew is not available yet. The cask in
`standalone/distribution/pdf-preview-ai.rb` is a publication template with a
placeholder checksum, and no tap is published. Use the download above.

## Features

- **Every page, every word.** PDF.js renders pages into a HiDPI canvas with a matching text layer, so text is sharp on Retina displays and selectable, copyable, and searchable with <kbd>⌘F</kbd> the way you expect. Only the pages around the one you are reading keep a canvas, so a 500-page document uses memory for a handful of pages instead of all of them, and zoom or a page jump redraws just that window.
- **Open and drop.** Use the toolbar's **Open**, the standard <kbd>⌘O</kbd> panel, **File → Open Recent**, or drop a file anywhere in the window. Non-PDF files are refused with a message instead of a blank page.
- **Locked PDFs.** A password-protected PDF asks for its password in the page. A wrong password is reported and asked again; cancelling explains that the file needs its password to open.
- **A native toolbar and find.** Previous/next page, a page field, zoom, fit width, settings, and the AI toggle sit in a standard macOS toolbar with the document title. The **View** menu adds Zoom In (<kbd>⌘+</kbd>), Zoom Out (<kbd>⌘−</kbd>), Actual Size (<kbd>⌘0</kbd>), and Fit Width (<kbd>⌘9</kbd>). <kbd>⌘P</kbd> prints the open PDF through the standard print panel. The search field finds text in every page with <kbd>⌘F</kbd>, including pages that are not currently drawn, renders the matching page, and walks the matches with Return and Shift-Return.
- **Ask about a selection.** Select text and a toolbar appears beside it: **Explain**, **Summarize**, **ID** (Indonesian), **EN** (English), or type your own question. The passage also appears in the composer straight away as a two-line card — the document name with **Sharing** underneath — above a short quote preview, removable with ×, so you can see exactly what the answer is about; it clears itself once the question is sent, and the sent question keeps a compact card with the document name and the quoted passage just above its bubble, without a remove button. Replies end with follow-up questions to keep the conversation going.
- **Capture a figure.** Choose **+ → Select from screen** and drag a box over a chart, table, or scan. The crop lands in the composer as a card with the document name and **Image from** underneath, ready to send with a question to a vision model, and disappears once sent. The sent question keeps a card with a small thumbnail of the crop above its bubble. **+ → Upload files…** attaches an image as-is, or a PDF's first page as an image labelled **PDF excerpt**.
- **Ask about the whole PDF.** **+ → Current PDF** attaches the open document as a **Sharing '<file name>'** card, and the question is sent with the text of every page, labelled `--- Page N ---` and capped at 60,000 characters (marked when truncated), so "summarize this document" has something to read. The card clears after sending. A scanned PDF without a text layer is refused with a hint to use **Select from screen**.
- **Knows where you are.** Every question carries the open document's name and the page in view — for example `Context: the user is reading "a4_500_pages.pdf", page 220 of 500.` — so "which page are we on?" is answered from the reader's position instead of the last line of the document.
- **Share several open PDFs.** **+** lists **Current PDF** and the other PDFs open in tabs under **Other open PDFs**. Pick the current one, one other, or several at once: the menu stays open while you check them, and each choice appears as its own card above the composer with a × to remove it. On send, the text of every attached document is read — the current one from the page, the others from their open documents — labelled by file name and page, and capped at 60,000 characters together. The request names each document, and the bubble and saved chat keep every card.
- **A library beside the page.** Reading a PDF uses three columns: the document library on the left, the page in the middle, and the assistant on the right. One compact segmented control switches the left panel between **Library**, **Pages**, and **Outline**. Library lists All Documents, Recently Opened, Favorites, Reading, custom collections and the PDFs open right now, with search, sorting, page progress, file names and a context menu to open, rename, favorite, file into a collection, or remove an entry — removing an entry never deletes the PDF on disk. Pages shows one thumbnail per page and follows the page in view; thumbnails are drawn only as they scroll into view. Outline lists the PDF's own bookmarks, nests sections, and jumps to the page a bookmark points at. Drag the panel edge to set its width between 200 and 320 points; the chosen tab, folder and width are remembered. The reader's own buttons collapse either side panel, and the page gets the space back. Below 780 points wide the side panels slide over the page instead of squeezing it, so the page stays the widest thing on screen.
- **Streamed answers.** Replies stream in as sanitized Markdown with code blocks, lists, tables, and KaTeX math. Stop a reply at any time, or retry a failed one.
- **Chat sessions per document.** Each PDF keeps its own chats (questions and answers, text only) in local storage. The header shows the open chat's title; the **History** button lists every saved chat with its last activity time and an **Active** badge, and clicking one switches to it. Each row has a × to delete that chat. **New chat** starts a fresh session without deleting the old ones, and clears the draft and attachments. A reply still streaming when you switch chats is saved to the chat that asked for it. Saved messages keep the attachment label and quoted text, so their cards return when you reopen a chat; image thumbnails are shown only while the app is open and are not stored. Settings lists every document with its size, the total stored size, a Delete button per document, and **Clear all**. Up to 10 sessions of 50 exchanges per document and 20 documents are kept.
- **Any OpenAI-compatible endpoint.** Base URL, API key, and model live in Settings. **Fetch models** fills the model list from the server's `/models` endpoint and keeps it for the composer, so the composer never calls `/models` itself; without a fetch its menu asks you to fetch in Settings. The model field stays free text for servers that do not implement `/models`. The composer's model chip shows a short name (e.g. **DeepSeek Flash**), lists the full ids in its searchable menu, and switches the model without opening Settings.
- **Revert a conversation.** Click or tap a completed question bubble, or focus it and press Enter/Space, to show **↶ Revert** below that bubble. Only one message action is shown at a time; click the same bubble again, click outside, or press Escape to hide it. After confirmation, Revert removes the selected question itself, its answer, and all later messages from the current saved session and future AI requests. Other sessions are unchanged. Revert is disabled while that session is generating an answer. Reverting the first question leaves an empty chat; there is no redo. This does not retract requests already sent to your AI provider.
- **System, light, or dark.** Follow macOS or pin a theme; the choice is remembered.
- **System language or pinned.** The interface follows the Mac's language. The **EN / ID** switch in the toolbar pins one instantly (System is in Settings); menus, toolbar, sidebar, and errors all switch together.
- **Native shell.** Native windows and tabs and native menus. The app is built unsigned and distributed as a GitHub release zip or Homebrew cask.

You can attach a screen selection and one or more PDFs to the same question,
in either order. The model receives the image and the PDFs’ extracted text.
Choose a model that supports images when sending a screen selection.
The counter next to the model estimates input tokens for the draft,
attachments, and conversation. It shows a percentage only if **Fetch models**
receives a context window for the selected model from the endpoint.

### Annotations and personal notes

- **Annotations:** select text to highlight, underline, or strike it out.
  Pick yellow, green, blue, pink, or orange for a highlight; the last color
  stays selected and the Extracts tab shows each extract's color. Use the
  annotation tools to pin a sticky note to a page or draw freehand.
  Markings stay in place when you zoom or reopen the same PDF.
- **Side Notes:** switch the sidebar from **AI Chat** to **Notes**. A new note
  links to the current page; select its page label to jump back. Notes support
  bold, italic, bullets, and checklists, and save as you edit.
- **Extracts:** the **Extracts** tab lists everything you highlighted,
  underlined, or struck out, oldest page first. Each entry shows the kind, the
  text you marked, a page button that jumps there, a copy button, and an
  editable title saved with the mark. A mark made before this tab existed
  still appears, with its page but no text.
- **Document info:** the **Info** tab shows the file name, page count, and the
  first twelve characters of the file's identity — the same digest that decides
  which document owns the notes and markings — and notes that nothing leaves
  the Mac.

Both features store data locally in the app, not in the PDF. A byte-for-byte
identical copy shares the same annotations and notes, even under a different
filename; an edited PDF is treated as a new document. Notes and annotations
are not included in chat requests. There is no PDF export or sync. Clearing
the app's web data removes them, and a full store can prevent new saves.

## Requirements

- macOS 15 or later
- Apple Silicon or Intel
- An OpenAI-compatible chat endpoint: a local server such as Ollama or LM Studio, or any hosted API that speaks `/chat/completions`

## AI settings

Open **Settings** in the toolbar and fill in:

| Field | Example | Notes |
| --- | --- | --- |
| Base URL | `http://localhost:11434/v1` | The API root, without `/chat/completions`. The app requests `<base>/models` and `<base>/chat/completions`. |
| API key | — | Optional for local servers. Shown as dots; **Show** reveals it. |
| Model | `llama3.1` | After fetching a model list, leave this blank and choose a model in the sidebar. If the endpoint does not return models, enter the ID here. |
| Theme | System | System, Light, or Dark. |
| Language | System | System, English, or Bahasa Indonesia. |

Settings are saved in the app's own web storage on this Mac. They are never written to the PDF, a log, or a commit.

Settings groups **AI Connection**, **Preferences**, and **Chat History** separately.
On narrow panels, **Fetch models** moves below the model field. Long PDF names in
history are shortened on screen; hover or focus a name to read it in full.
**Clear all history** asks for confirmation before deleting chat history for every PDF;
connection settings and API keys are kept.

## Privacy

- The PDF never leaves your Mac. Only your question, the selected quote or captured area, and the conversation so far are sent — to the endpoint you configured, and nowhere else.
- Selections and settings stay local until you press a question button or **Send**.
- A local endpoint keeps everything on your Mac; a hosted endpoint sees the text you asked about, so treat it like any other service you send documents to.
- API keys are stored locally and never appear in error messages.

## How requests are made

The app calls your endpoint from the viewer with a normal `fetch`. WebKit enforces CORS for cross-origin requests, and some local servers do not answer preflight requests. When that fetch fails at the network level, the same request is retried once through a native `URLSession` transport in the app, which is not subject to CORS. Only `http://` and `https://` URLs are accepted, and request bodies are capped at 1 MiB. TypeScript parses the streamed response in both cases, so streaming, stopping, and error reporting behave the same.

## Building from source

```sh
git clone https://github.com/mhiqrambg/pdf-preview-ai
cd pdf-preview-ai
open standalone/pdf-preview-ai.xcodeproj
```

Build and run the `pdf-preview-ai` scheme. No extra package resolves on first build.

The viewer is written in TypeScript and bundled with esbuild into `pdf-preview-ai/PDFViewer/`. `standalone/Viewer/`, `standalone/Notices/`, and the icon assets are prepared from that output and checked in — so the app builds from a clean checkout without Node.js. After changing anything in `scripts/pdf-viewer-bundle/src/`, install its dependencies, rebuild the bundle, and refresh the prepared inputs:

```sh
npm ci --prefix scripts/pdf-viewer-bundle
npm run build --prefix scripts/pdf-viewer-bundle
bash standalone/scripts/sync-resources.sh
```

### Checks

```sh
npm test --prefix scripts/pdf-viewer-bundle
npm run typecheck --prefix scripts/pdf-viewer-bundle
swift test --package-path standalone
bash standalone/tests/packaging-check.sh
```

### Project layout

```
standalone/                    App target and prepared inputs
  native/                      AppKit host: windows, menus, bridge, routing
  Viewer/                      Prepared viewer bundle (HTML, JS, CSS, worker, illustration)
  Notices/                     Dependency notices and resource manifest
  Assets.xcassets/             App icons and logos
  pdf-preview-ai.xcodeproj     Xcode project
  Version.xcconfig             Marketing and build version (single source of truth)
  scripts/                     Archive, release, rollback, resource sync
  tests/                       Host policy and packaging tests
scripts/pdf-viewer-bundle/     TypeScript viewer source, tests, and esbuild build
docs/                          Design, provenance, and app icon
```

## Releasing

Releases are built by **GitHub Actions**. There is no signing, notarization, or
auto-update service: the assets are an unsigned `.app` zip and a `.dmg` attached to a
GitHub release. A Homebrew cask template exists, but no tap is published yet.

To prepare a release, update both `MARKETING_VERSION` and
`CURRENT_PROJECT_VERSION` in `standalone/Version.xcconfig` and add the matching
`CHANGELOG.md` entry. Then run `bash standalone/scripts/release.sh` to create
and push the `v<version>` tag; the `release.yml` workflow verifies the tag against
`Version.xcconfig`, builds the standalone project, and attaches the zip, checksum
and disk image to the tag's GitHub release. To undo,
`standalone/scripts/rollback-release.sh <version> --yes` deletes the GitHub release
and tag.

Publication is blocked until the Icons8 empty-state illustration's redistribution
permission is resolved; see `standalone/Notices/RESOURCE-NOTES.md`.

To build without tagging, run **Actions → Build → Run workflow**. It builds the
same universal Release app, keeps the zip and the disk image as workflow artifacts,
and publishes both as a `preview-<run>` prerelease so anyone can download it from Releases. The
binary carries both `arm64` and `x86_64`, so it runs on Apple Silicon and Intel
Macs on macOS 15 or later; the workflow fails if either slice is missing.

The Homebrew cask in `standalone/distribution/pdf-preview-ai.rb` is a template,
not installable yet: it carries a placeholder checksum and no tap is published.
Until then, install from the release download above.

### Contributing

Pull requests are welcome. For larger changes, please open an issue first to discuss what you'd like to change.

1. Create a branch from `main`.
2. Run the app and verify the change end-to-end (UI changes need a manual smoke test — there's no UI test suite yet).
3. Keep PRs focused; one logical change per PR.
4. Match the existing Swift and TypeScript style (no formatter is enforced; mirror nearby code).

## Support

PDF Preview is free and MIT-licensed.

## Acknowledgments

- [PDF.js](https://mozilla.github.io/pdf.js/) — Bundled PDF renderer and text layer
- [KaTeX](https://katex.org/) — Bundled math typesetter for streamed answers
- [marked](https://marked.js.org/) and [DOMPurify](https://github.com/cure53/DOMPurify) — Markdown parsing and sanitizing of model output
- [Icons8](https://icons8.com) — Empty-state illustration (Concept style) and PDF, visibility, and trash icons (iOS outline); native toolbar glyphs are SF Symbols
- [Markdown Preview](https://github.com/pluk-inc/markdown-preview) — The idea and starting point for this project. Its MIT notice is kept in [LICENSE](LICENSE) and shipped in the app's `Notices` folder.

## License

[MIT](LICENSE)
