import "./styles.css";
import "./annotations.css";
import "./sideNotes.css";
import "katex/dist/katex.min.css";
import { AnnotationController, isAnnotation, type Annotation } from "./annotations";
import { createDocumentStore, type DocumentStore } from "./documentStore";
import { FindController } from "./find";
import { applyTranslations, resolveLanguage, setLanguage, t } from "./i18n";
import { ImageSelectionController } from "./imageSelection";
import { Inspector } from "./inspector";
import { LibraryNav } from "./libraryNav";
import { LibraryPanel, type LibraryDocument } from "./libraryPanel";
import { loadLibrary, recordDocument, saveLibrary, type LibraryData } from "./libraryStore";
import { OutlinePanel } from "./outlinePanel";
import { ThumbnailPanel } from "./thumbnails";
import { PdfViewer, type DocumentText, type PdfViewerState } from "./pdfLoader";
import { SelectionPopover } from "./selectionPopover";
import { SidebarController, type SharedDocument } from "./sidebar";
import { SidebarPanels } from "./sidebarPanels";
import { SideNotesController, isSideNote } from "./sideNotes";
import { SettingsController } from "./settingsView";
import {
  loadSettings, saveSettings, MAX_LIBRARY_WIDTH, MIN_LIBRARY_WIDTH, type ThemeMode,
} from "./settings";

function requiredElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Missing viewer element: ${selector}`);
  }
  return element;
}

const scrollContainer = requiredElement<HTMLElement>("#viewer-scroll");
const pagesContainer = requiredElement<HTMLElement>("#pages");
const emptyState = requiredElement<HTMLElement>("#empty-state");
const status = requiredElement<HTMLElement>("#status");
const annotationTools = requiredElement<HTMLElement>("#annotation-tools");
const selectionMarkup = requiredElement<HTMLElement>("#selection-markup");
const sidebarPanels = new SidebarPanels(requiredElement<HTMLElement>("#ai-sidebar"));
const notesPanel = requiredElement<HTMLElement>("#notes-panel");
const params = new URLSearchParams(window.location.search);
const documentKey = params.get("documentKey");
let settings = loadSettings();
applyTheme(settings.theme);

function requestPassword(incorrect: boolean): Promise<string | null> {
  const dialog = requiredElement<HTMLDialogElement>("#pdf-password-dialog");
  const form = requiredElement<HTMLFormElement>("#pdf-password-form");
  const input = requiredElement<HTMLInputElement>("#pdf-password-input");
  const message = requiredElement<HTMLElement>("#pdf-password-message");
  const cancel = requiredElement<HTMLButtonElement>("#cancel-pdf-password");
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: string | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      form.onsubmit = null;
      cancel.onclick = null;
      dialog.close();
      resolve(value);
    };
    message.textContent = t(incorrect ? "viewer.passwordIncorrect" : "viewer.passwordPrompt");
    input.value = "";
    // The form would close itself before we could read the field.
    form.onsubmit = (event) => {
      event.preventDefault();
      if (input.value.length === 0) {
        return;
      }
      finish(input.value);
    };
    cancel.onclick = () => finish(null);
    dialog.addEventListener("close", () => finish(null), { once: true });
    dialog.showModal();
    input.focus();
  });
}

let settingsController!: SettingsController;
let annotations: AnnotationController | undefined;
let annotationStore: DocumentStore<Annotation> | undefined;
let libraryData: LibraryData = loadLibrary();
const libraryPanel = new LibraryPanel(requiredElement<HTMLElement>("#library-panel"), {
  activate: (id) => postMessage("documents", { action: "activate", id }),
  onData: (data) => {
    libraryData = data;
    saveLibrary(data);
  },
  onSource: (source) => {
    settings = { ...settings, librarySource: source };
    saveSettings(settings);
  },
});
libraryPanel.setData(libraryData);
libraryPanel.setSource(settings.librarySource);
new LibraryNav(
  requiredElement<HTMLElement>("#library-panel"),
  settings.libraryTab,
  (tab) => {
    settings = { ...settings, libraryTab: tab };
    saveSettings(settings);
  },
);
const thumbnails = new ThumbnailPanel(requiredElement<HTMLElement>("#pages-view"), {
  drawThumbnail: (page, canvas, width) => viewer.drawThumbnail(page, canvas, width),
  goToPage: (page) => viewer.goToPage(page),
});
const outlinePanel = new OutlinePanel(requiredElement<HTMLElement>("#outline-view"), (page) => {
  viewer.goToPage(page);
});
const inspector = new Inspector(requiredElement<HTMLElement>("#ai-sidebar"), (page) => {
  viewer.goToPage(page);
}, (id, title) => {
  const mark = annotationStore?.read().find((item) => item.id === id);
  if (mark !== undefined && mark.type === "markup") {
    annotationStore?.upsert({ ...mark, title });
  }
  refreshInspector();
});

function syncHighlightColor(): void {
  for (const swatch of document.querySelectorAll<HTMLElement>("[data-highlight-color]")) {
    swatch.setAttribute(
      "aria-pressed",
      String(swatch.dataset.highlightColor === settings.highlightColor),
    );
  }
}
syncHighlightColor();

function refreshInspector(): void {
  inspector.renderExtracts(annotationStore?.read() ?? []);
}

let lastPageCount = -1;

function renderProvenance(pageCount: number): void {
  if (pageCount === lastPageCount) {
    return;
  }
  lastPageCount = pageCount;
  inspector.renderProvenance({
    name: params.get("name") ?? "PDF Preview",
    pageCount,
    digest: documentKey,
  });
  refreshInspector();
}
let sideNotes: SideNotesController | undefined;
const viewer = new PdfViewer(scrollContainer, pagesContainer, {
  onStateChange(state) {
    postState(state);
  },
  onError(error) {
    showError(error.message);
  },
  onPageRender(page, shell, viewport) {
    annotations?.mountPage(page, shell, viewport);
  },
  requestPassword,
});
let sidebar: SidebarController;
const imageSelection = new ImageSelectionController(pagesContainer, (area) => {
  sidebarPanels.showAssistant();
  sidebar.attachImage(area);
});
if (documentKey !== null && /^[a-f0-9]{64}$/.test(documentKey)) {
  annotationStore = createDocumentStore("annotations", documentKey, isAnnotation);
  annotations = new AnnotationController(
    pagesContainer, annotationTools, annotationStore,
    () => viewer.pageNumber, () => imageSelection.cancel(), () => refreshInspector(),
  );
}
sidebar = new SidebarController(
  () => settings,
  (model) => {
    settings = { ...settings, model };
    saveSettings(settings);
  },
  startImageCapture,
  () => viewer.documentText(),
  () => ({ page: viewer.pageNumber, count: viewer.pageCount }),
  requestOpenDocuments,
  requestSharedDocumentText,
);
settingsController = new SettingsController(
  () => settings,
  (nextSettings) => {
    settings = nextSettings;
    saveSettings(settings);
    applyTheme(settings.theme);
    sidebar.refreshModel();
    applyLanguage();
  },
  undefined,
  (name) => sidebar.clearHistory(name),
  () => sidebar.refreshModel(),
);
const pendingDocumentTexts = new Map<string, (text: DocumentText | null) => void>();

function requestOpenDocuments(): void {
  postMessage("documents", { action: "list" });
}

function requestSharedDocumentText(id: string): Promise<DocumentText | null> {
  return new Promise((resolve) => {
    pendingDocumentTexts.set(id, resolve);
    postMessage("documents", { action: "text", id });
    window.setTimeout(() => {
      if (pendingDocumentTexts.get(id) === resolve) {
        pendingDocumentTexts.delete(id);
        resolve(null);
      }
    }, 20_000);
  });
}

const find = new FindController(pagesContainer, {
  pageText: () => viewer.pageTexts(),
  ensurePage: (pageNumber) => {
    if (pageNumber !== viewer.pageNumber) {
      viewer.goToPage(pageNumber);
    }
    return viewer.ensurePage(pageNumber);
  },
  pageElement: (pageNumber) => viewer.pageElement(pageNumber),
}, (matches) => postMessage("findState", { matches }));
sidebar.setDocumentName(params.get("name"));
const documentName = params.get("name");
const readerTitle = requiredElement<HTMLElement>("#reader-title");
readerTitle.textContent = documentName ?? "PDF Preview";
readerTitle.title = documentName ?? "PDF Preview";

applyLanguage();

installBridge();

requiredElement<HTMLButtonElement>("#choose-file-button").addEventListener("click", () => {
  postMessage("chooseFile");
});

const workspace = requiredElement<HTMLElement>("#workspace");
const libraryToggle = requiredElement<HTMLButtonElement>("#open-library");
const inspectorToggle = requiredElement<HTMLButtonElement>("#open-inspector");

function setLibraryOpen(open: boolean): void {
  workspace.dataset.libraryOpen = String(open);
  libraryToggle.setAttribute("aria-expanded", String(open));
}

// On a narrow window the library would cover the page, so start collapsed.
setLibraryOpen(window.innerWidth > 780);
libraryToggle.addEventListener("click", () => {
  setLibraryOpen(workspace.dataset.libraryOpen !== "true");
});
requiredElement<HTMLButtonElement>("#close-library").addEventListener("click", () => {
  setLibraryOpen(false);
  libraryToggle.focus();
});

function libraryWidth(value: number): number {
  return Math.min(MAX_LIBRARY_WIDTH, Math.max(MIN_LIBRARY_WIDTH, Math.round(value)));
}

function applyLibraryWidth(width: number): void {
  workspace.style.setProperty("--library-width", `${width}px`);
  libraryResizer.setAttribute("aria-valuenow", String(width));
}
function setLibraryWidth(width: number): void {
  settings = { ...settings, libraryWidth: width };
  saveSettings(settings);
  applyLibraryWidth(width);
}
const libraryResizer = requiredElement<HTMLElement>("#library-resizer");
applyLibraryWidth(settings.libraryWidth);
libraryResizer.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
    return;
  }
  event.preventDefault();
  setLibraryWidth(libraryWidth(settings.libraryWidth + (event.key === "ArrowRight" ? 16 : -16)));
});
libraryResizer.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  const startX = event.clientX;
  const startWidth = settings.libraryWidth;
  let width = startWidth;
  libraryResizer.setPointerCapture(event.pointerId);
  const move = (moveEvent: PointerEvent): void => {
    width = libraryWidth(startWidth + moveEvent.clientX - startX);
    applyLibraryWidth(width);
  };
  const end = (): void => {
    libraryResizer.removeEventListener("pointermove", move);
    libraryResizer.removeEventListener("pointerup", end);
    libraryResizer.removeEventListener("pointercancel", end);
    setLibraryWidth(width);
  };
  libraryResizer.addEventListener("pointermove", move);
  libraryResizer.addEventListener("pointerup", end);
  libraryResizer.addEventListener("pointercancel", end);
});
inspectorToggle.addEventListener("click", () => {
  sidebar.toggle();
  inspectorToggle.setAttribute(
    "aria-expanded",
    String(workspace.dataset.sidebarOpen === "true"),
  );
});

const selectionPopover = new SelectionPopover(
  pagesContainer,
  requiredElement<HTMLElement>("#selection-popover"),
  (request) => {
    sidebarPanels.showAssistant();
    sidebar.handleSelectionRequest(request);
  },
  (quote) => sidebar.previewSelection(quote),
  (kind, range, quote, color) => {
    if (kind === "highlight" && color !== undefined) {
      settings = { ...settings, highlightColor: color };
      saveSettings(settings);
      syncHighlightColor();
    }
    if (annotations !== undefined) {
      annotations.addMarkup(kind, range, quote, color ?? settings.highlightColor);
      sidebar.discardSelectionPreview(quote);
    }
  },
);
selectionPopover.start();

window.addEventListener("beforeunload", () => {
  selectionPopover.destroy();
  settingsController.destroy();
  annotations?.destroy();
  sideNotes?.destroy();
  void viewer.destroy();
});

void loadNativeDocument();

function postState(state: PdfViewerState): void {
  scriptHandler()?.postMessage({
    pageNumber: state.pageNumber,
    pageCount: state.pageCount,
    zoom: state.zoom,
  });
  renderProvenance(state.pageCount);
  thumbnails.setDocument(state.pageCount);
  thumbnails.setCurrent(state.pageNumber);
  recordReading(state);
}

function recordReading(state: PdfViewerState): void {
  if (documentKey === null || state.pageCount === 0) {
    return;
  }
  const entry = libraryData.entries.find((item) => item.digest === documentKey);
  if (entry !== undefined && entry.progress === state.pageNumber && entry.pages === state.pageCount) {
    return;
  }
  libraryData = recordDocument(libraryData, {
    digest: documentKey,
    name: params.get("name") ?? "PDF",
    pages: state.pageCount,
    progress: state.pageNumber,
  });
  saveLibrary(libraryData);
  libraryPanel.setData(libraryData);
}

function startImageCapture(): void {
  annotations?.cancelMode();
  imageSelection.start();
}

function scriptHandler(): { postMessage: (message: unknown) => void } | undefined {
  return postMessageHandler("viewerState");
}

function postMessage(name: string, body: unknown = {}): void {
  postMessageHandler(name)?.postMessage(body);
}

function postMessageHandler(
  name: string,
): { postMessage: (message: unknown) => void } | undefined {
  const webkit = (window as unknown as {
    webkit?: { messageHandlers?: Record<string, { postMessage: (message: unknown) => void }> };
  }).webkit;
  return webkit?.messageHandlers?.[name];
}

// The native toolbar drives the viewer through this object; the page has no
// toolbar of its own.
function installBridge(): void {
  (window as unknown as { pdfPreview: unknown }).pdfPreview = {
    nextPage: () => viewer.nextPage(),
    previousPage: () => viewer.previousPage(),
    goToPage: (pageNumber: number) => viewer.goToPage(pageNumber),
    zoomIn: () => void viewer.zoomIn(),
    zoomOut: () => void viewer.zoomOut(),
    actualSize: () => void viewer.setZoom(1),
    fitToWidth: () => void viewer.fitToWidth(),
    toggleSidebar: () => sidebar.toggle(sidebarPanels.notesFocusTarget),
    setReadingMode: (enabled: boolean) => {
      document.documentElement.toggleAttribute("data-reading-mode", enabled);
    },
    openSettings: () => settingsController.open(),
    find: (query: string): void => { void find.search(query); },
    findNext: (): void => { void find.next(); },
    findPrevious: (): void => { void find.previous(); },
    clearFind: () => find.clear(),
    setOpenDocuments: (documents: SharedDocument[]) => {
      sidebar.setOpenDocuments(documents);
      libraryPanel.setOpenDocuments(documents as LibraryDocument[]);
    },
    receiveDocumentText: (
      id: string,
      text: string | null,
      pages: number,
      truncated: boolean,
    ) => {
      const resolve = pendingDocumentTexts.get(id);
      if (resolve === undefined) {
        return;
      }
      pendingDocumentTexts.delete(id);
      resolve(text === null ? null : { text, pages, truncated });
    },
    chooseFile: () => postMessage("chooseFile"),
    setDragState: (active: boolean) => {
      document.body.classList.toggle("is-dragging", active);
    },
    startImageSelection: startImageCapture,
    setLanguagePreference: (preference: string) => {
      const next = preference === "en" || preference === "id" ? preference : "system";
      settings = { ...settings, language: next };
      saveSettings(settings);
      applyLanguage();
    },
  };
}

async function loadNativeDocument(): Promise<void> {
  // WebKit refuses a subresource fetch across hosts of a custom scheme, so the
  // app serves the same bytes at the page's own host.
  try {
    const response = await fetch("./current.pdf");
    if (!response.ok) {
      showEmpty();
      return;
    }
    await loadBytes(new Uint8Array(await response.arrayBuffer()));
  } catch (error) {
    // The scheme handler answers a missing document with a 404, and a failed
    // subresource load reaches the page as a network error.
    if (error instanceof TypeError) {
      showEmpty();
      return;
    }
    showError(messageFrom(error));
  }
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : t("viewer.openFailed");
}

async function loadBytes(data: Uint8Array): Promise<void> {
  imageSelection.cancel();
  sidebar.clearSelection();
  status.textContent = t("viewer.loading");
  status.hidden = false;
  emptyState.hidden = true;

  try {
    thumbnails.reset();
    outlinePanel.render([]);
    pagesContainer.hidden = false;
    await viewer.load(data);
    outlinePanel.render(await viewer.outline());
    if (sideNotes === undefined && documentKey !== null && /^[a-f0-9]{64}$/.test(documentKey)) {
      sideNotes = new SideNotesController(
        notesPanel, createDocumentStore("notes", documentKey, isSideNote),
        () => viewer.pageNumber, (page) => viewer.goToPage(page),
      );
    }
    status.hidden = true;
    annotationTools.hidden = selectionMarkup.hidden = annotations === undefined;
    sidebarPanels.setNotesAvailable(sideNotes !== undefined);
  } catch (error) {
    showError(messageFrom(error));
  }
}

function showEmpty(): void {
  disableDocumentTools();
  pagesContainer.hidden = true;
  status.hidden = true;
  emptyState.hidden = false;
  postState({ pageNumber: 1, pageCount: 0, zoom: 1 });
}

function showError(message: string): void {
  disableDocumentTools();
  pagesContainer.hidden = true;
  emptyState.hidden = true;
  status.textContent = message;
  status.hidden = false;
}

function disableDocumentTools(): void {
  annotationTools.hidden = selectionMarkup.hidden = true;
  annotations?.cancelMode();
  sidebarPanels.setNotesAvailable(false);
}

function applyTheme(theme: ThemeMode): void {
  document.documentElement.dataset.theme = theme;
}

function applyLanguage(): void {
  const nativeLanguage = params.get("lang");
  const language = resolveLanguage(
    settings.language === "system" && (nativeLanguage === "en" || nativeLanguage === "id")
      ? nativeLanguage
      : settings.language,
  );
  setLanguage(language);
  applyTranslations();
  sidebar.refreshLanguage();
  thumbnails.refreshLanguage();
  libraryPanel.refreshLanguage();
  outlinePanel.refreshLanguage();
  annotations?.refreshLanguage();
  sideNotes?.refreshLanguage();
  refreshInspector();
  postMessageHandler("language")?.postMessage({
    preference: settings.language,
    language,
  });
}
