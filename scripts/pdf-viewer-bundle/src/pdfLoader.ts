import {
  getDocument,
  GlobalWorkerOptions,
  TextLayer,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type PageViewport,
} from "pdfjs-dist";
import { t } from "./i18n";

if (typeof window !== "undefined") {
  GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.min.mjs", window.location.href).href;
}

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 4;

export function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

export function calculateFitScale(
  containerWidth: number,
  pageWidth: number,
  horizontalPadding: number,
): number {
  if (pageWidth <= 0) {
    return 1;
  }
  const scale = (containerWidth - horizontalPadding) / pageWidth;
  return clampZoom(Math.round(scale * 100) / 100);
}

export function clampPageNumber(pageNumber: number, pageCount: number): number {
  return Math.min(Math.max(1, Math.round(pageNumber)), Math.max(1, pageCount));
}

export interface CanvasSize {
  cssWidth: number;
  cssHeight: number;
  pixelWidth: number;
  pixelHeight: number;
}

export function calculateCanvasSize(
  width: number,
  height: number,
  outputScale: number,
): CanvasSize {
  return {
    cssWidth: width,
    cssHeight: height,
    pixelWidth: Math.ceil(width * outputScale),
    pixelHeight: Math.ceil(height * outputScale),
  };
}

export class RenderCoordinator {
  private generation = 0;
  private cancelers: Array<() => void> = [];

  begin(cancelers: Array<() => void> = []): number {
    for (const cancel of this.cancelers) {
      cancel();
    }
    this.cancelers = cancelers;
    this.generation += 1;
    return this.generation;
  }

  track(cancel: () => void): void {
    this.cancelers.push(cancel);
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  cancel(): void {
    this.begin();
  }
}

export const MAX_DOCUMENT_CHARS = 60_000;

export interface DocumentText {
  text: string;
  pages: number;
  truncated: boolean;
}

export function joinPageTexts(
  pages: string[],
  maxChars = MAX_DOCUMENT_CHARS,
): DocumentText {
  const parts: string[] = [];
  let length = 0;
  let truncated = false;
  for (const [index, page] of pages.entries()) {
    const body = page.trim();
    if (body.length === 0) {
      continue;
    }
    const chunk = `--- Page ${index + 1} ---\n${body}\n\n`;
    if (length + chunk.length > maxChars) {
      const room = maxChars - length;
      if (room > 0) {
        parts.push(chunk.slice(0, room));
      }
      truncated = true;
      break;
    }
    parts.push(chunk);
    length += chunk.length;
  }
  return { text: parts.join("").trim(), pages: pages.length, truncated };
}

export interface OutlineEntry {
  title: string;
  page: number | null;
  children: OutlineEntry[];
}

export interface PdfViewerState {
  pageNumber: number;
  pageCount: number;
  zoom: number;
}

export interface PdfViewerCallbacks {
  onStateChange(state: PdfViewerState): void;
  onError(error: Error): void;
  requestPassword(incorrect: boolean): Promise<string | null>;
  onPageRender?(page: number, shell: HTMLElement, viewport: PageViewport): void;
}

export class PdfViewer {
  private loadingTask: PDFDocumentLoadingTask | null = null;
  private document: PDFDocumentProxy | null = null;
  private documentTextCache: DocumentText | null = null;
  private pageTextCache: string[] | null = null;
  private pageTextPromise: Promise<string[]> | null = null;
  private zoom = 1;
  private currentPage = 1;
  private readonly coordinator = new RenderCoordinator();
  private observer: IntersectionObserver | null = null;
  private shells: HTMLElement[] = [];
  private baseSizes: Array<{ width: number; height: number }> = [];
  private readonly livePages = new Set<number>();
  private readonly renderPromises = new Map<number, Promise<void>>();
  private readonly textPromises = new Map<number, Promise<void>>();
  private renderGeneration = 0;
  private windowToken = 0;

  private static readonly RENDER_RADIUS = 2;
  private static readonly KEEP_RADIUS = 3;

  constructor(
    private readonly scrollContainer: HTMLElement,
    private readonly pagesContainer: HTMLElement,
    private readonly callbacks: PdfViewerCallbacks,
  ) {}

  async load(data: Uint8Array): Promise<void> {
    await this.destroyDocument();
    this.currentPage = 1;
    this.loadingTask = getDocument({ data });
    let passwordCancelled = false;
    // PasswordResponses.INCORRECT_PASSWORD is 2; the second prompt should say
    // the first attempt failed instead of repeating the plain request.
    this.loadingTask.onPassword = (
      updatePassword: (password: string) => void,
      reason: number,
    ) => {
      void this.callbacks.requestPassword(reason === 2).then((password) => {
        if (password === null) {
          passwordCancelled = true;
          void this.loadingTask?.destroy();
          return;
        }
        updatePassword(password);
      });
    };

    try {
      this.document = await this.loadingTask.promise;
      this.renderGeneration = this.coordinator.begin();
      await this.buildPageShells();
      this.goToPage(1);
    } catch (error) {
      if (passwordCancelled) {
        throw new Error(t("viewer.passwordRequired"));
      }
      if (this.document === null) {
        this.callbacks.onError(asError(error));
      }
      throw error;
    }
  }

  async setZoom(scale: number): Promise<void> {
    const nextZoom = clampZoom(scale);
    if (nextZoom === this.zoom || this.document === null) {
      return;
    }
    // Keep the current page anchored where it is, resize every shell in one
    // frame, then redraw only the pages around the viewport.
    const anchor = this.captureAnchor();
    this.windowToken += 1;
    this.renderGeneration = this.coordinator.begin();
    this.clearLivePages();
    this.zoom = nextZoom;
    this.resizeShells();
    this.restoreAnchor(anchor);
    await this.updateWindow(this.currentPage, this.renderGeneration);
    this.emitState();
  }

  async zoomIn(): Promise<void> {
    await this.setZoom(this.zoom + 0.1);
  }

  async zoomOut(): Promise<void> {
    await this.setZoom(this.zoom - 0.1);
  }

  async fitToWidth(): Promise<void> {
    if (this.document === null) {
      return;
    }
    const page = await this.document.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    await this.setZoom(calculateFitScale(this.scrollContainer.clientWidth, viewport.width, 48));
  }

  /** Draws one page into a small canvas for the page list. */
  async drawThumbnail(pageNumber: number, canvas: HTMLCanvasElement, width: number): Promise<void> {
    const pdf = this.document;
    if (pdf === null) {
      return;
    }
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const outputScale = window.devicePixelRatio || 1;
    const size = calculateCanvasSize(viewport.width, viewport.height, outputScale);
    canvas.width = size.pixelWidth;
    canvas.height = size.pixelHeight;
    canvas.style.width = `${size.cssWidth}px`;
    canvas.style.height = `${size.cssHeight}px`;
    await page.render({
      canvas,
      viewport,
      transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
    }).promise;
  }

  goToPage(pageNumber: number): void {
    const pageCount = this.document?.numPages ?? 1;
    this.currentPage = clampPageNumber(pageNumber, pageCount);
    const page = this.shells[this.currentPage - 1];
    page?.scrollIntoView({ block: "start" });
    if (this.document !== null) {
      void this.updateWindow(this.currentPage, this.renderGeneration);
    }
    this.emitState();
  }

  nextPage(): void {
    this.goToPage(this.currentPage + 1);
  }

  previousPage(): void {
    this.goToPage(this.currentPage - 1);
  }

  /** The PDF's own bookmarks, each with the page it points at. */
  async outline(): Promise<OutlineEntry[]> {
    const pdf = this.document;
    if (pdf === null) {
      return [];
    }
    // PDF.js resolves null, not an empty array, when the PDF has no bookmarks.
    const raw = (await pdf.getOutline()) ?? [];
    const resolve = async (nodes: typeof raw): Promise<OutlineEntry[]> => {
      const entries: OutlineEntry[] = [];
      for (const node of nodes) {
        let page: number | null = null;
        try {
          const dest = typeof node.dest === "string" ? await pdf.getDestination(node.dest) : node.dest;
          const ref = Array.isArray(dest) ? dest[0] : null;
          if (ref !== null && typeof ref === "object") {
            page = (await pdf.getPageIndex(ref)) + 1;
          }
        } catch {
          page = null;
        }
        entries.push({
          title: node.title,
          page,
          children: await resolve(node.items as typeof raw),
        });
      }
      return entries;
    };
    return resolve(raw);
  }

  async documentText(): Promise<DocumentText> {
    if (this.document === null) {
      throw new Error("No PDF is open.");
    }
    if (this.documentTextCache !== null) {
      return this.documentTextCache;
    }
    const pages = await this.pageTexts();
    this.documentTextCache = joinPageTexts(pages);
    return this.documentTextCache;
  }

  get pageCount(): number {
    return this.document?.numPages ?? 0;
  }

  get pageNumber(): number {
    return this.currentPage;
  }

  pageElement(pageNumber: number): HTMLElement | null {
    return this.shells[pageNumber - 1] ?? null;
  }

  // Search needs the text of every page, not just the pages that happen to be
  // rendered, so the text is extracted once and reused by find and the AI.
  async pageTexts(): Promise<string[]> {
    const document = this.document;
    if (document === null) {
      return [];
    }
    if (this.pageTextCache !== null) {
      return this.pageTextCache;
    }
    if (this.pageTextPromise !== null) {
      return this.pageTextPromise;
    }
    this.pageTextPromise = (async () => {
      const pages = new Array<string>(document.numPages);
      let next = 1;
      // Extracting 500 pages one by one makes the first search wait too long;
      // a small worker pool overlaps page loading and text extraction.
      const extract = async (): Promise<void> => {
        for (;;) {
          const pageNumber = next;
          next += 1;
          if (pageNumber > document.numPages) {
            return;
          }
          const page = await document.getPage(pageNumber);
          const content = await page.getTextContent();
          pages[pageNumber - 1] = content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ");
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(8, document.numPages) }, extract),
      );
      if (this.document === document) {
        this.pageTextCache = pages;
      }
      return pages;
    })();
    try {
      return await this.pageTextPromise;
    } finally {
      this.pageTextPromise = null;
    }
  }

  async ensurePage(pageNumber: number): Promise<void> {
    if (this.document === null) {
      return;
    }
    await this.updateWindow(pageNumber, this.renderGeneration);
    // Find marks spans, so it must wait for the canvas and text layer even
    // though the shell was already placed in the document.
    await this.renderPromises.get(pageNumber)?.catch(() => {});
    await this.textPromises.get(pageNumber)?.catch(() => {});
  }

  async destroy(): Promise<void> {
    this.observer?.disconnect();
    this.coordinator.cancel();
    await this.destroyDocument();
  }

  private async destroyDocument(): Promise<void> {
    this.coordinator.cancel();
    this.windowToken += 1;
    this.observer?.disconnect();
    this.observer = null;
    this.pagesContainer.replaceChildren();
    this.shells = [];
    this.baseSizes = [];
    this.livePages.clear();
    this.renderPromises.clear();
    this.textPromises.clear();
    this.pageTextCache = null;
    this.pageTextPromise = null;

    const loadingTask = this.loadingTask;
    this.loadingTask = null;
    this.document = null;
    this.documentTextCache = null;

    if (loadingTask !== null) {
      await loadingTask.destroy();
    }
  }

  private async buildPageShells(): Promise<void> {
    const pdf = this.document;
    if (pdf === null) {
      return;
    }
    this.observer?.disconnect();
    this.observer = null;
    this.livePages.clear();
    this.shells = [];
    this.baseSizes = [];
    this.pagesContainer.replaceChildren();

    const fragment = document.createDocumentFragment();
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      this.baseSizes.push({ width: viewport.width, height: viewport.height });

      const shell = document.createElement("section");
      shell.className = "pdf-page";
      shell.dataset.pageNumber = String(pageNumber);
      shell.setAttribute("aria-label", `Page ${pageNumber}`);
      this.shells.push(shell);
      this.applyShellSize(pageNumber - 1);
      fragment.append(shell);
      // Only the size is needed here; the page is rendered when it enters the
      // window. Do not clean up here: a cleaned proxy can stall the render
      // that follows.
    }
    this.pagesContainer.append(fragment);

    this.observer = this.makePageObserver();
    for (const shell of this.shells) {
      this.observer.observe(shell);
    }
  }

  private applyShellSize(index: number): void {
    const size = this.baseSizes[index];
    const shell = this.shells[index];
    if (size === undefined || shell === undefined) {
      return;
    }
    shell.style.width = `${size.width * this.zoom}px`;
    shell.style.height = `${size.height * this.zoom}px`;
  }

  private resizeShells(): void {
    this.shells.forEach((_, index) => this.applyShellSize(index));
  }

  private clearLivePages(): void {
    for (const pageNumber of [...this.livePages]) {
      this.unrenderPage(pageNumber);
    }
  }

  private unrenderPage(pageNumber: number): void {
    const shell = this.shells[pageNumber - 1];
    shell?.replaceChildren();
    shell?.removeAttribute("data-rendered");
    this.livePages.delete(pageNumber);
    this.renderPromises.delete(pageNumber);
    this.textPromises.delete(pageNumber);
  }


  private async updateWindow(pageNumber: number, generation: number): Promise<void> {
    const document = this.document;
    if (document === null) {
      return;
    }
    // A newer window supersedes this one; in-flight renders still finish and
    // stay cached, but this loop stops adding more pages.
    const token = ++this.windowToken;
    const center = clampPageNumber(pageNumber, document.numPages);

    for (const live of [...this.livePages]) {
      if (Math.abs(live - center) > PdfViewer.KEEP_RADIUS) {
        this.unrenderPage(live);
      }
    }

    const start = Math.max(1, center - PdfViewer.RENDER_RADIUS);
    const end = Math.min(document.numPages, center + PdfViewer.RENDER_RADIUS);
    for (let page = start; page <= end; page += 1) {
      if (token !== this.windowToken || !this.coordinator.isCurrent(generation)) {
        return;
      }
      if (!this.livePages.has(page)) {
        await this.renderPage(page, generation);
      } else {
      }
    }
  }

  // Text layers are slower than canvases because they wait on fonts, so each
  // starts as soon as its canvas is ready and never blocks the page window.
  private startTextLayer(pageNumber: number, info: {
    page: PDFPageProxy;
    container: HTMLElement;
    viewport: PageViewport;
    generation: number;
    shell: HTMLElement;
  }): void {
    if (!this.livePages.has(pageNumber) || this.textPromises.has(pageNumber)) {
      return;
    }
    const promise = (async () => {
      const textLayer = new TextLayer({
        textContentSource: info.page.streamTextContent(),
        container: info.container,
        viewport: info.viewport,
      });
      this.coordinator.track(() => textLayer.cancel());
      await textLayer.render();
      if (this.coordinator.isCurrent(info.generation)) {
        info.shell.dataset.rendered = "true";
      }
    })();
    this.textPromises.set(pageNumber, promise);
    void promise.catch(() => {});
  }

  private async renderPage(pageNumber: number, generation: number): Promise<void> {
    const pdf = this.document;
    const shell = this.shells[pageNumber - 1];
    if (pdf === null || shell === undefined) {
      return;
    }
    this.livePages.add(pageNumber);

    let createdCanvas: HTMLCanvasElement | null = null;
    try {
      const page = await pdf.getPage(pageNumber);
      if (!this.coordinator.isCurrent(generation)) {
        return;
      }
      const viewport = page.getViewport({ scale: this.zoom });
      const outputScale = window.devicePixelRatio || 1;
      const size = calculateCanvasSize(viewport.width, viewport.height, outputScale);

      const canvas = document.createElement("canvas");
      createdCanvas = canvas;
      canvas.width = size.pixelWidth;
      canvas.height = size.pixelHeight;
      canvas.style.width = `${size.cssWidth}px`;
      canvas.style.height = `${size.cssHeight}px`;

      const textLayerElement = document.createElement("div");
      textLayerElement.className = "textLayer";
      textLayerElement.style.width = `${size.cssWidth}px`;
      textLayerElement.style.height = `${size.cssHeight}px`;
      textLayerElement.style.setProperty("--total-scale-factor", String(viewport.scale));

      shell.replaceChildren(canvas, textLayerElement);

      const renderTask = page.render({
        canvas,
        viewport,
        transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
      });
      this.coordinator.track(() => renderTask.cancel());

      const renderPromise = (async () => {
        await renderTask.promise;
        if (!this.coordinator.isCurrent(generation) || !this.livePages.has(pageNumber)) {
          return;
        }
        // The text layer typesets with this CSS variable, and an unset one
        // makes every span inherit the page width instead of its font size.
        shell.style.setProperty("--scale-factor", String(viewport.scale));
        this.startTextLayer(pageNumber, {
          page,
          container: textLayerElement,
          viewport,
          generation,
          shell,
        });
        this.notifyPageRender(pageNumber, shell, viewport);
      })();
      this.renderPromises.set(pageNumber, renderPromise);
      void renderPromise.catch(() => {
        if (shell.querySelector("canvas") === createdCanvas) {
          shell.replaceChildren();
          this.livePages.delete(pageNumber);
          this.renderPromises.delete(pageNumber);
          this.textPromises.delete(pageNumber);
        }
      });
    } catch (error) {
      // A cancelled render must not claim the slot; leave the shell empty for
      // the next window. Only clear it if a newer render has not replaced it.
      if (shell.querySelector("canvas") === createdCanvas) {
        shell.replaceChildren();
        this.livePages.delete(pageNumber);
        this.renderPromises.delete(pageNumber);
        this.textPromises.delete(pageNumber);
      }
      if (this.coordinator.isCurrent(generation)) {
        throw error;
      }
    }
  }

  private notifyPageRender(page: number, shell: HTMLElement, viewport: PageViewport): void {
    try {
      this.callbacks.onPageRender?.(page, shell, viewport);
    } catch (error) {
      this.callbacks.onError(asError(error));
    }
  }

  private captureAnchor(): { page: number; offset: number } {
    const shell = this.shells[this.currentPage - 1];
    if (shell === undefined) {
      return { page: this.currentPage, offset: 0 };
    }
    const rect = shell.getBoundingClientRect();
    const container = this.scrollContainer.getBoundingClientRect();
    return { page: this.currentPage, offset: rect.top - container.top };
  }

  private restoreAnchor(anchor: { page: number; offset: number }): void {
    const shell = this.shells[anchor.page - 1];
    if (shell === undefined) {
      return;
    }
    const rect = shell.getBoundingClientRect();
    const container = this.scrollContainer.getBoundingClientRect();
    this.scrollContainer.scrollTop += rect.top - container.top - anchor.offset;
  }

  private makePageObserver(): IntersectionObserver {
    return new IntersectionObserver(
      () => {
        // IntersectionObserver only reports pages that crossed a threshold, so
        // its ratios go stale when a jump keeps a page inside the same band.
        // Measuring every page right now keeps the indicator on the page the
        // reader is actually looking at.
        const container = this.scrollContainer.getBoundingClientRect();
        const visible = this.shells
          .map((shell) => {
            const rect = shell.getBoundingClientRect();
            const overlap = Math.min(rect.bottom, container.bottom) - Math.max(rect.top, container.top);
            return { shell, ratio: overlap / Math.max(1, rect.height) };
          })
          .sort((left, right) => right.ratio - left.ratio)[0];
        if (visible === undefined || visible.ratio <= 0) {
          return;
        }
        const pageNumber = Number(visible.shell.dataset.pageNumber);
        if (Number.isFinite(pageNumber) && pageNumber !== this.currentPage) {
          this.currentPage = pageNumber;
          void this.updateWindow(pageNumber, this.renderGeneration);
          this.emitState();
        }
      },
      { root: this.scrollContainer, threshold: [0.25, 0.5, 0.75] },
    );
  }

  private emitState(): void {
    this.callbacks.onStateChange({
      pageNumber: this.currentPage,
      pageCount: this.document?.numPages ?? 0,
      zoom: this.zoom,
    });
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
