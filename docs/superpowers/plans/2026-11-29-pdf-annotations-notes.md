# PDF Annotations and Side Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add persistent PDF annotations and private, page-linked rich text notes to the standalone reader.

**Architecture:** Keep PDF.js for rendering and the existing WKWebView sidebar. Store annotations and notes separately in local app web storage, keyed by a SHA-256 digest of the source PDF supplied by the native host.

**Tech Stack:** Swift / AppKit, TypeScript, PDF.js, DOMPurify, Vitest.

**Spec:** The approved chat design: highlight, underline, strikethrough, sticky notes, freehand ink with persistent page geometry; private rich text notes with page links, bullets, checklists and autosave.

## Global Constraints

- macOS 15+, no new dependency, no editing original PDFs, no PDF export and no network or AI sharing of note content.
- Preserve finder, image capture, text selection and AI sidebar behavior. Add both English and Indonesian UI strings.
- Work on `feat/pdf-annotations-notes` in the current checkout. Do not push or publish.

## Review Focus

- Same filename, different PDF bytes: annotations and notes never cross documents.
- Corrupt data or full local storage: show an error without overwriting the last saved state or losing the open draft.
- A page leaves the render window, then returns at another zoom: marks align with the same page content.
- Pointer cancellation or capture-mode conflict: no stray stroke and no blocked normal reading gestures.
- Pasted text and saved rich text are sanitized; the checked state of a checklist item and its page link survive reload.

### Task 1: Document identity and local storage (controller)

**Files:** `standalone/native/ReaderWindow.swift`, `standalone/tests/BridgeLifecycleTests.swift`, `scripts/pdf-viewer-bundle/src/documentStore.ts` and `documentStore.test.ts`.

**Produces:** a `documentKey` URL query item (lowercase 64-digit hexadecimal digest) for native document windows; `DocumentStore<T extends { id: string }>` with `read(): T[]`, `upsert(item: T): void`, `remove(id: string): void`; `createDocumentStore<T>(collection: "annotations" | "notes", documentKey: string, isItem: (value: unknown) => value is T, storage?: Pick<Storage, "getItem" | "setItem">): DocumentStore<T>`; `newDocumentItemId(): string`. Store operations throw on IO, bad JSON, or invalid data. Mutations read the latest records before changing only the target ID.

- [ ] Test same record ID in two distinct document digests and collections; only the matching record loads. Test upsert/remove across two store instances, and assert corrupt stored text and a failed write leave the last stored data untouched.
- [ ] Run `npm test --prefix scripts/pdf-viewer-bundle -- src/documentStore.test.ts`; observe red.
- [ ] Implement the store and supply the document digest using CryptoKit. Leave the existing session UUID unchanged.
- [ ] Run the focused test and build the app; review the scoped diff and commit locally.

### Task 2: Annotation overlay and gestures (subagent)

**Files:** `scripts/pdf-viewer-bundle/src/annotations.ts`, `annotations.css`, `annotations.test.ts`, `pdfLoader.ts`, `selectionPopover.ts`, and scoped tests for those two existing files if needed.

**Consumes:** Task 1 store. **Produces:** `Annotation` and `isAnnotation(value: unknown): value is Annotation`, `AnnotationController(root: HTMLElement, toolbar: HTMLElement, store: DocumentStore<Annotation>, getPage: () => number, cancelImageCapture: () => void)` with `mountPage(page: number, shell: HTMLElement, viewport: PageViewport): void`, `addMarkup(kind: MarkupKind, range: Range): void`, `cancelMode(): void`, `refreshLanguage(): void`, `destroy(): void`. `MarkupKind = "highlight" | "underline" | "strikethrough"`. Add `PdfViewer` option `onPageRender?(page: number, shell: HTMLElement, viewport: PageViewport): void`; add optional fifth `SelectionPopover` argument `(kind: MarkupKind, range: Range) => void`, with buttons marked `data-markup-action` owned by Task 4. Append overlay only to live pages; do not retain removed overlays.

- [ ] Test multiline selection renders separate markers, persisted PDF-space marks redraw at a different scale, and invalid/cancelled ink is not stored. Use known page transforms and literal expected coordinates. Observe red before implementing.
- [ ] Add text markup, click-to-place sticky note, freehand pointer gestures and delete. Keep normal text selection available outside drawing and sticky-note modes; preserve a failed note draft and surface persistence failures. Use existing theme tokens.
- [ ] Verify focused tests and `npm run typecheck --prefix scripts/pdf-viewer-bundle`; self-review and commit locally.

### Task 3: Private notes editor (subagent)

**Files:** `scripts/pdf-viewer-bundle/src/sideNotes.ts`, `sideNotes.css`, `sideNotes.test.ts`.

**Consumes:** Task 1 store. **Produces:** `SideNote` and `isSideNote(value: unknown): value is SideNote`, `SideNotesController(root: HTMLElement, store: DocumentStore<SideNote>, getPage: () => number, goToPage: (page: number) => void)` with `refreshLanguage(): void`, `destroy(): void`. Task 4 supplies the panel root and owns sidebar visibility.

- [ ] Test creating from page 12, editing and reopening with the linked page intact; a toggled checklist item restores checked; malicious markup is stripped; a failed save keeps the draft and reports error. Observe red.
- [ ] Implement a small rich text editor with bold, italic, bullets and interactive checklists. Save edits locally, support deletion with confirmation, and let users jump to the recorded page. Do not persist scripts, links, styles or arbitrary HTML attributes. Use existing theme tokens.
- [ ] Verify focused tests and typecheck; self-review and commit locally.

### Task 4: Integration, documentation and verification (controller)

**Files:** `scripts/pdf-viewer-bundle/src/main.ts`, `index.html`, `i18n.ts`, `styles.css`, `sidebarPanels.ts`, `sidebarPanels.test.ts`, `README.md`, generated viewer bundles and resource manifest.

**Consumes:** Task 1 storage contract, Task 2 overlay/selection hooks, Task 3 notes controller.

- [ ] Verify Notes stays private and active AI streaming/history state is not reset when toggling panels. Verify annotation tools are disabled until a PDF is loaded, and starting AI image capture exits annotation mode.
- [ ] Add AI and Notes controls to the existing sidebar, connect both feature modules and the markup controls, and update the README with retention limits and no PDF export.
- [ ] Run viewer typecheck/build and resource sync, the focused tests, then build and launch the standalone app without taking over the user's display. Check open/reopen, zoom, independent documents, both languages/themes, keyboard controls, and existing image capture. Report anything not exercised.
- [ ] Review the full branch before offering integration; do not merge, push or tag.
