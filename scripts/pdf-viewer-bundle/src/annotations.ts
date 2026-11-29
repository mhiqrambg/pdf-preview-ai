import type { PageViewport } from "pdfjs-dist";
import { newDocumentItemId, type DocumentStore } from "./documentStore";
import { t, type StringKey } from "./i18n";

export type MarkupKind = "highlight" | "underline" | "strikethrough";

export const HIGHLIGHT_COLORS = ["yellow", "green", "blue", "pink", "orange"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export const HIGHLIGHT_HEX: Record<HighlightColor, string> = {
  yellow: "#f4c542",
  green: "#7bc96f",
  blue: "#63a4ff",
  pink: "#f48fb1",
  orange: "#f6a04d",
};

export function isHighlightColor(value: unknown): value is HighlightColor {
  return typeof value === "string" && (HIGHLIGHT_COLORS as readonly string[]).includes(value);
}

export interface Point {
  x: number;
  y: number;
}

export type Quad = [Point, Point, Point, Point];

interface AnnotationBase {
  id: string;
  page: number;
}

export interface MarkupAnnotation extends AnnotationBase {
  type: "markup";
  kind: MarkupKind;
  quads: Quad[];
  /** Highlight ink; absent means yellow. */
  color?: HighlightColor;
  /** Selected text, captured so the inspector can list it as an extract. */
  quote?: string;
  /** Title the reader gives the extract; empty means untitled. */
  title?: string;
}

export interface NoteAnnotation extends AnnotationBase {
  type: "note";
  x: number;
  y: number;
  text: string;
}

export interface InkAnnotation extends AnnotationBase {
  type: "ink";
  points: Point[];
}

export type Annotation = MarkupAnnotation | NoteAnnotation | InkAnnotation;

export interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function isMarkupKind(value: unknown): value is MarkupKind {
  return value === "highlight" || value === "underline" || value === "strikethrough";
}

function isPoint(value: unknown): value is Point {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { x, y } = value as { x?: unknown; y?: unknown };
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y);
}

function isQuad(value: unknown): value is Quad {
  return Array.isArray(value) && value.length === 4 && value.every(isPoint);
}

export function isAnnotation(value: unknown): value is Annotation {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) {
    return false;
  }
  if (typeof record.page !== "number" || !Number.isInteger(record.page) || record.page < 1) {
    return false;
  }
  switch (record.type) {
    case "markup":
      return (
        isMarkupKind(record.kind)
        && Array.isArray(record.quads)
        && record.quads.length > 0
        && record.quads.every(isQuad)
        && (record.color === undefined || isHighlightColor(record.color))
        && (record.quote === undefined || typeof record.quote === "string")
        && (record.title === undefined || typeof record.title === "string")
      );
    case "note":
      return isPoint(record) && typeof record.text === "string";
    case "ink":
      return (
        Array.isArray(record.points)
        && record.points.length >= 2
        && record.points.every(isPoint)
      );
    default:
      return false;
  }
}

const MIN_MARK_SIZE = 1;
// A selection that covers most of a page is a whole-page bounding box, not a
// line of text; storing it would paint the entire page.
const MAX_PAGE_COVERAGE = 0.5;

export function markupQuads(
  rects: ArrayLike<RectLike>,
  page: RectLike,
  viewport: PageViewport,
): Quad[] {
  const quads: Quad[] = [];
  const pageArea = (page.right - page.left) * (page.bottom - page.top);
  for (const rect of Array.from(rects)) {
    const left = Math.max(rect.left, page.left);
    const right = Math.min(rect.right, page.right);
    const top = Math.max(rect.top, page.top);
    const bottom = Math.min(rect.bottom, page.bottom);
    if (right - left < MIN_MARK_SIZE || bottom - top < MIN_MARK_SIZE) {
      continue;
    }
    if ((right - left) * (bottom - top) >= pageArea * MAX_PAGE_COVERAGE) {
      continue;
    }
    quads.push([
      toPdfPoint(viewport, left - page.left, top - page.top),
      toPdfPoint(viewport, right - page.left, top - page.top),
      toPdfPoint(viewport, right - page.left, bottom - page.top),
      toPdfPoint(viewport, left - page.left, bottom - page.top),
    ]);
  }
  return quads;
}

function toPdfPoint(viewport: PageViewport, x: number, y: number): Point {
  const [pdfX, pdfY] = viewport.convertToPdfPoint(x, y) as [number, number];
  return { x: pdfX, y: pdfY };
}

function toViewportPoint(viewport: PageViewport, point: Point): [number, number] {
  return viewport.convertToViewportPoint(point.x, point.y) as [number, number];
}

function escapeAnnotationId(id: string): string {
  // jsdom (and older WebKit) has no CSS.escape; ids are generated
  // alphanumeric, so a quote/backslash escape is a safe fallback.
  const css = (globalThis as unknown as { CSS?: { escape?: (value: string) => string } }).CSS;
  if (typeof css?.escape === "function") {
    return css.escape(id);
  }
  return id.replace(/["\\]/g, "\\$&");
}

type Mode = "note" | "ink" | "erase";

interface PageEntry {
  shell: HTMLElement;
  viewport: PageViewport;
  layer: SVGSVGElement;
}

interface NoteEditor {
  element: HTMLElement;
  heading: HTMLElement;
  textarea: HTMLTextAreaElement;
  error: HTMLElement;
  save: HTMLButtonElement;
  remove: HTMLButtonElement;
  cancel: HTMLButtonElement;
  close: HTMLButtonElement;
  annotation: NoteAnnotation;
  isNew: boolean;
  opener: Element | null;
}

interface InkStroke {
  entry: PageEntry;
  pointerId: number;
  points: Array<{ x: number; y: number }>;
  path: SVGPathElement;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const MIN_STROKE_LENGTH = 3;
const MIN_POINT_GAP = 0.5;

// The sticky-note glyph is the project's own stroke: the free Icons8 set has
// no sticky note, and the premium one (note/12581) may not be redistributed.
// Draw (edit/49) and Remove (trash/1942) use the free Icons8 PNGs in assets/
// as currentColor masks; the build inlines them.
const NOTE_ICON = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h6l2.5 2.5v8.5h-8.5z"/><path d="M10 2.5v2.5h2.5M6 8h4M6 10.5h4"/></svg>';
const CLOSE_ICON = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
const TRASH_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M6.5 4V2.8c0-.4.3-.8.8-.8h1.4c.4 0 .8.4.8.8V4M4 4l.7 9.2c0 .5.4.8.9.8h4.8c.5 0 .9-.3.9-.8L12 4M6.5 7v4M9.5 7v4"/></svg>';

export class AnnotationController {
  private readonly pages = new Map<number, PageEntry>();
  private readonly modeButtons: HTMLButtonElement[] = [];
  private readonly created: HTMLElement[] = [];
  private readonly status: HTMLElement;
  private mode: Mode | null = null;
  private editor: NoteEditor | null = null;
  private ink: InkStroke | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly toolbar: HTMLElement,
    private readonly store: DocumentStore<Annotation>,
    private readonly getPage: () => number,
    private readonly cancelImageCapture: () => void,
    private readonly onChange: () => void = () => {},
  ) {
    this.status = document.createElement("p");
    this.status.className = "annotation-status";
    this.status.setAttribute("role", "status");
    this.status.hidden = true;
    this.toolbar.classList.add("annotation-toolbar");
    this.toolbar.setAttribute("aria-label", t("annotations.label"));
    this.buildToolbar();
    this.root.addEventListener("pointerdown", this.handlePointerDown);
    this.root.addEventListener("click", this.handleClick);
    document.addEventListener("keydown", this.handleKeyDown);
  }

  mountPage(page: number, shell: HTMLElement, viewport: PageViewport): void {
    if (!this.root.contains(shell)) {
      return;
    }
    this.pages.delete(page);
    shell
      .querySelectorAll<HTMLElement>(".annotation-layer, .annotation-note, .annotation-delete")
      .forEach((element) => element.remove());

    const layer = svgElement("svg");
    layer.classList.add("annotation-layer");
    layer.setAttribute("aria-hidden", "true");
    layer.setAttribute("focusable", "false");
    shell.append(layer);

    const entry: PageEntry = { shell, viewport, layer };
    this.pages.set(page, entry);
    for (const annotation of this.readAnnotations()) {
      if (annotation.page === page) {
        this.renderAnnotation(entry, annotation);
      }
    }
    if (this.mode === "erase") {
      this.renderDeleteButtons(entry);
    }
  }

  addMarkup(
    kind: MarkupKind,
    range: Range,
    quote = "",
    color: HighlightColor = "yellow",
  ): void {
    const rects = Array.from(range.getClientRects());
    const text = quote.trim().slice(0, 500);
    let saved = 0;
    let failed = false;
    // Snapshot the keys: refreshPage replaces the current entry.
    for (const page of [...this.pages.keys()]) {
      const entry = this.liveEntry(page);
      if (entry === null) {
        continue;
      }
      const bounds = entry.shell.getBoundingClientRect();
      const pageBounds: RectLike = {
        left: bounds.left,
        top: bounds.top,
        right: bounds.right,
        bottom: bounds.bottom,
      };
      const local = rects.filter(
        (rect) =>
          rect.right > pageBounds.left
          && rect.left < pageBounds.right
          && rect.bottom > pageBounds.top
          && rect.top < pageBounds.bottom,
      );
      const quads = markupQuads(local, pageBounds, entry.viewport);
      if (quads.length === 0) {
        continue;
      }
      const annotation: MarkupAnnotation = {
        id: newDocumentItemId(),
        page,
        type: "markup",
        kind,
        quads,
      };
      if (kind === "highlight" && color !== "yellow") {
        annotation.color = color;
      }
      if (text.length > 0) {
        annotation.quote = text;
      }
      try {
        this.store.upsert(annotation);
        saved += 1;
        this.refreshPage(page);
      } catch {
        failed = true;
      }
    }
    // One final status: a failed page must not be masked by a later success.
    if (failed) {
      this.showStatus(t("annotations.saveFailed"));
    } else if (saved === 0) {
      this.showStatus(t("annotations.markupFailed"));
    } else {
      this.clearStatus();
    }
  }

  cancelMode(): void {
    this.cancelStroke();
    this.setMode(null);
  }

  refreshLanguage(): void {
    this.toolbar.setAttribute("aria-label", t("annotations.label"));
    for (const button of this.modeButtons) {
      this.setToolLabel(button, button.dataset.annotationMode as Mode);
    }
    this.refreshDeleteButtons();
    const editor = this.editor;
    if (editor !== null) {
      editor.heading.textContent = t("annotations.noteEditor");
      editor.textarea.setAttribute("aria-label", t("annotations.noteEditor"));
      editor.textarea.placeholder = t("annotations.notePlaceholder");
      editor.save.textContent = t("settings.save");
      const removeLabel = editor.remove.querySelector("span");
      if (removeLabel !== null) {
        removeLabel.textContent = t(
          editor.element.dataset.armed === "true"
            ? "annotations.confirmDelete"
            : "annotations.deleteNote",
        );
      }
      editor.remove.setAttribute(
        "aria-label",
        t(
          editor.element.dataset.armed === "true"
            ? "annotations.confirmDelete"
            : "annotations.deleteNote",
        ),
      );
      editor.cancel.textContent = t("settings.cancel");
      editor.close.setAttribute("aria-label", t("annotations.closeNote"));
      editor.close.title = t("annotations.closeNote");
      const page = editor.element.querySelector(".annotation-editor-page");
      if (page !== null) {
        page.textContent = t("notes.page", { page: editor.annotation.page });
      }
    }
  }

  destroy(): void {
    this.closeEditor();
    this.cancelStroke();
    this.root.removeEventListener("pointerdown", this.handlePointerDown);
    this.root.removeEventListener("click", this.handleClick);
    document.removeEventListener("keydown", this.handleKeyDown);
    for (const entry of this.pages.values()) {
      entry.shell
        .querySelectorAll<HTMLElement>(".annotation-layer, .annotation-note, .annotation-delete")
        .forEach((element) => element.remove());
    }
    this.pages.clear();
    this.setMode(null);
    for (const element of this.created) {
      element.remove();
    }
    this.toolbar.classList.remove("annotation-toolbar");
  }

  private buildToolbar(): void {
    for (const mode of ["note", "ink", "erase"] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.annotationMode = mode;
      button.setAttribute("aria-pressed", "false");
      this.setToolLabel(button, mode);
      const icon = document.createElement("span");
      icon.className = "annotation-tool-icon";
      icon.setAttribute("aria-hidden", "true");
      // The free Icons8 set has no sticky-note glyph, so this one is the
      // project's own stroke; Draw and Remove use the Icons8 PNG masks.
      if (mode === "note") {
        icon.innerHTML = NOTE_ICON;
      }
      button.append(icon);
      button.addEventListener("click", (event) => {
        const next = this.mode === mode ? null : mode;
        this.setMode(next);
        // Keyboard activation of Sticky note is the pointer gesture's
        // alternative: place one note at the page center and leave the mode.
        if (mode === "note" && next === "note" && event.detail === 0) {
          this.addNoteAtCenter();
        }
      });
      this.modeButtons.push(button);
      this.created.push(button);
      this.toolbar.append(button);
    }
    this.toolbar.append(this.status);
    this.created.push(this.status);
  }

  // The toolbar is icon-only; the tool name lives in the tooltip and the
  // accessible name.
  private setToolLabel(button: HTMLButtonElement, mode: Mode): void {
    const label = t(modeKey(mode));
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  private setMode(mode: Mode | null): void {
    this.mode = mode;
    for (const button of this.modeButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.annotationMode === mode));
    }
    if (mode === null) {
      delete this.root.dataset.annotationMode;
    } else {
      this.root.dataset.annotationMode = mode;
    }
    if (mode !== null) {
      this.cancelImageCapture();
    }
    this.refreshDeleteButtons();
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.mode === null || this.mode === "erase") {
      return;
    }
    const target = event.target as Element;
    if (target.closest(".annotation-editor") !== null) {
      return;
    }
    const shell = target.closest<HTMLElement>(".pdf-page");
    if (shell === null || !this.root.contains(shell)) {
      return;
    }
    const page = Number(shell.dataset.pageNumber);
    const entry = this.liveEntry(page);
    if (entry === null || entry.shell !== shell) {
      return;
    }
    event.preventDefault();
    if (this.mode === "note") {
      const bounds = shell.getBoundingClientRect();
      const point = toPdfPoint(
        entry.viewport,
        event.clientX - bounds.left,
        event.clientY - bounds.top,
      );
      this.setMode(null);
      this.openNote(
        {
          id: newDocumentItemId(),
          page,
          type: "note",
          x: point.x,
          y: point.y,
          text: "",
        },
        true,
        { x: event.clientX, y: event.clientY },
      );
      return;
    }
    if (this.mode === "ink") {
      this.beginStroke(entry, event);
    }
  };

  private handleClick = (event: MouseEvent): void => {
    const target = event.target as Element;
    const remove = target.closest<HTMLButtonElement>(".annotation-delete");
    if (remove !== null) {
      this.removeAnnotation(remove.dataset.annotationId);
      return;
    }
    if (this.mode !== null) {
      return;
    }
    const marker = target.closest<HTMLElement>(".annotation-note");
    if (marker === null) {
      return;
    }
    const annotation = this.readAnnotations().find(
      (item) => item.id === marker.dataset.annotationId,
    );
    if (annotation?.type === "note") {
      const bounds = marker.getBoundingClientRect();
      this.openNote(annotation, false, { x: bounds.right, y: bounds.bottom });
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") {
      return;
    }
    if (this.ink !== null) {
      this.cancelStroke();
      this.setMode(null);
      return;
    }
    if (this.editor !== null) {
      // A Delete confirmation is reversible: Escape disarms it and keeps
      // the draft instead of closing anything.
      if (this.editor.element.dataset.armed === "true") {
        this.disarmDelete(this.editor);
        return;
      }
      // Escape must not silently throw away typed text; Cancel is explicit.
      if (!this.editorIsDirty(this.editor)) {
        this.closeEditor();
      }
      return;
    }
    if (this.mode !== null) {
      this.setMode(null);
    }
  };

  private addNoteAtCenter(): void {
    const page = this.getPage();
    const entry = this.liveEntry(page);
    if (entry === null) {
      return;
    }
    const point = toPdfPoint(entry.viewport, entry.viewport.width / 2, entry.viewport.height / 2);
    // Match the pointer gesture: placing the note ends sticky-note mode.
    this.setMode(null);
    this.openNote(
      {
        id: newDocumentItemId(),
        page,
        type: "note",
        x: point.x,
        y: point.y,
        text: "",
      },
      true,
      { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    );
  }

  private beginStroke(entry: PageEntry, event: PointerEvent): void {
    if (this.ink !== null) {
      this.cancelStroke();
    }
    const path = svgElement("path");
    path.classList.add("annotation-ink-draft");
    entry.layer.append(path);
    this.ink = {
      entry,
      pointerId: event.pointerId,
      points: [this.localPoint(entry, event.clientX, event.clientY)],
      path,
    };
    this.drawStroke();
    entry.shell.addEventListener("lostpointercapture", this.handleLostPointerCapture);
    window.addEventListener("blur", this.handleWindowBlur);
    document.addEventListener("pointermove", this.handlePointerMove);
    document.addEventListener("pointerup", this.handlePointerUp);
    document.addEventListener("pointercancel", this.handlePointerCancel);
    try {
      entry.shell.setPointerCapture(event.pointerId);
    } catch {
      // Capture is best-effort; the pointerId and buttons guards still keep
      // the stroke honest when the engine cannot capture.
    }
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const stroke = this.ink;
    if (stroke === null || event.pointerId !== stroke.pointerId) {
      return;
    }
    if ((event.buttons & 1) === 0) {
      // The button was released outside the window; stop instead of growing
      // a draft on hover.
      this.cancelStroke();
      return;
    }
    if (!this.isLive(stroke.entry)) {
      this.cancelStroke();
      return;
    }
    const point = this.localPoint(stroke.entry, event.clientX, event.clientY);
    const last = stroke.points[stroke.points.length - 1];
    if (last !== undefined && Math.hypot(point.x - last.x, point.y - last.y) < MIN_POINT_GAP) {
      return;
    }
    stroke.points.push(point);
    this.drawStroke();
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const stroke = this.ink;
    if (stroke === null || event.pointerId !== stroke.pointerId) {
      return;
    }
    if (!this.isLive(stroke.entry)) {
      this.cancelStroke();
      this.setMode(null);
      return;
    }
    this.endStrokeListeners();
    this.ink = null;
    stroke.path.remove();
    if (strokeLength(stroke.points) < MIN_STROKE_LENGTH) {
      this.setMode(null);
      return;
    }
    const points = stroke.points.map((point) => toPdfPoint(stroke.entry.viewport, point.x, point.y));
    const annotation: InkAnnotation = {
      id: newDocumentItemId(),
      page: Number(stroke.entry.shell.dataset.pageNumber),
      type: "ink",
      points,
    };
    try {
      this.store.upsert(annotation);
      this.clearStatus();
      this.refreshPage(annotation.page);
    } catch {
      this.showStatus(t("annotations.saveFailed"));
    }
    this.setMode(null);
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (this.ink === null || event.pointerId !== this.ink.pointerId) {
      return;
    }
    this.cancelStroke();
    this.setMode(null);
  };

  private readonly handleLostPointerCapture = (event: PointerEvent): void => {
    if (this.ink !== null && event.pointerId === this.ink.pointerId) {
      this.cancelStroke();
    }
  };

  private readonly handleWindowBlur = (): void => {
    if (this.ink !== null) {
      this.cancelStroke();
    }
  };

  private cancelStroke(): void {
    const stroke = this.ink;
    this.endStrokeListeners();
    stroke?.path.remove();
    this.ink = null;
  }

  private endStrokeListeners(): void {
    document.removeEventListener("pointermove", this.handlePointerMove);
    document.removeEventListener("pointerup", this.handlePointerUp);
    document.removeEventListener("pointercancel", this.handlePointerCancel);
    window.removeEventListener("blur", this.handleWindowBlur);
    const stroke = this.ink;
    if (stroke === null) {
      return;
    }
    stroke.entry.shell.removeEventListener("lostpointercapture", this.handleLostPointerCapture);
    try {
      if (stroke.entry.shell.hasPointerCapture?.(stroke.pointerId)) {
        stroke.entry.shell.releasePointerCapture(stroke.pointerId);
      }
    } catch {
      // The pointer may already have released the capture on its way out.
    }
  }

  private drawStroke(): void {
    const stroke = this.ink;
    if (stroke === null) {
      return;
    }
    stroke.path.setAttribute(
      "d",
      stroke.points
        .map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`)
        .join(" "),
    );
  }

  private localPoint(
    entry: PageEntry,
    clientX: number,
    clientY: number,
  ): { x: number; y: number } {
    const bounds = entry.shell.getBoundingClientRect();
    return { x: clientX - bounds.left, y: clientY - bounds.top };
  }

  private renderAnnotation(entry: PageEntry, annotation: Annotation): void {
    switch (annotation.type) {
      case "markup": {
        const group = svgElement("g");
        group.classList.add("annotation-mark", `annotation-${annotation.kind}`);
        group.dataset.annotationId = annotation.id;
        if (annotation.kind === "highlight") {
          group.style.setProperty("--mark-color", HIGHLIGHT_HEX[annotation.color ?? "yellow"]);
        }
        for (const quad of annotation.quads) {
          const corners = quad.map((point) => toViewportPoint(entry.viewport, point));
          const polygon = svgElement("polygon");
          polygon.setAttribute(
            "points",
            corners.map(([x, y]) => `${x},${y}`).join(" "),
          );
          group.append(polygon);
          if (annotation.kind !== "highlight") {
            const [topLeft, topRight, bottomRight, bottomLeft] = corners as [
              [number, number],
              [number, number],
              [number, number],
              [number, number],
            ];
            const line = svgElement("line");
            if (annotation.kind === "underline") {
              line.setAttribute("x1", String(bottomLeft[0]));
              line.setAttribute("y1", String(bottomLeft[1]));
              line.setAttribute("x2", String(bottomRight[0]));
              line.setAttribute("y2", String(bottomRight[1]));
            } else {
              line.setAttribute("x1", String((topLeft[0] + bottomLeft[0]) / 2));
              line.setAttribute("y1", String((topLeft[1] + bottomLeft[1]) / 2));
              line.setAttribute("x2", String((topRight[0] + bottomRight[0]) / 2));
              line.setAttribute("y2", String((topRight[1] + bottomRight[1]) / 2));
            }
            group.append(line);
          }
        }
        entry.layer.append(group);
        return;
      }
      case "note": {
        const marker = document.createElement("button");
        marker.type = "button";
        marker.classList.add("annotation-note");
        marker.dataset.annotationId = annotation.id;
        marker.setAttribute("aria-label", t("annotations.openNote", { page: annotation.page }));
        marker.innerHTML = NOTE_ICON;
        const [x, y] = toViewportPoint(entry.viewport, annotation);
        marker.style.left = `${x}px`;
        marker.style.top = `${y}px`;
        entry.shell.append(marker);
        return;
      }
      case "ink": {
        const path = svgElement("path");
        path.classList.add("annotation-ink");
        path.dataset.annotationId = annotation.id;
        path.setAttribute(
          "d",
          annotation.points
            .map((point) => toViewportPoint(entry.viewport, point))
            .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`)
            .join(" "),
        );
        entry.layer.append(path);
        return;
      }
    }
  }

  private refreshPage(page: number): void {
    this.onChange();
    const entry = this.liveEntry(page);
    if (entry !== null) {
      this.mountPage(page, entry.shell, entry.viewport);
    }
  }

  private isLive(entry: PageEntry): boolean {
    // The mounted layer's parent is the identity that matters: PDF.js clears
    // the shell and inserts the next canvas before the mount callback, so a
    // canvas can be newer than this entry's viewport.
    return entry.layer.parentElement === entry.shell && this.root.contains(entry.shell);
  }

  private liveEntry(page: number): PageEntry | null {
    const entry = this.pages.get(page);
    if (entry === undefined) {
      return null;
    }
    if (!this.isLive(entry)) {
      this.pages.delete(page);
      return null;
    }
    return entry;
  }

  private refreshDeleteButtons(): void {
    for (const [page, entry] of [...this.pages]) {
      entry.shell.querySelectorAll(".annotation-delete").forEach((element) => element.remove());
      // A re-render or an unrendered shell drops the layer; only a new mount
      // may put an overlay back.
      if (!this.isLive(entry)) {
        this.pages.delete(page);
        continue;
      }
      if (this.mode === "erase") {
        this.renderDeleteButtons(entry);
      }
    }
  }

  private renderDeleteButtons(entry: PageEntry): void {
    const page = Number(entry.shell.dataset.pageNumber);
    for (const annotation of this.readAnnotations()) {
      if (annotation.page !== page) {
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.classList.add("annotation-delete");
      button.dataset.annotationId = annotation.id;
      button.setAttribute("aria-label", t("annotations.deleteAria", { page }));
      button.textContent = "×";
      const point = annotationAnchor(annotation);
      const [x, y] = toViewportPoint(entry.viewport, point);
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
      entry.shell.append(button);
    }
  }

  private removeAnnotation(id: string | undefined): void {
    if (id === undefined) {
      return;
    }
    const entry = this.readAnnotations().find((item) => item.id === id);
    try {
      this.store.remove(id);
      this.clearStatus();
      // A re-render can detach the overlay layer while its badges and note
      // markers are still on screen; refreshPage cannot reach those, so drop
      // them by id or the deleted item keeps a clickable, dead control.
      this.root
        .querySelectorAll<HTMLElement>(`[data-annotation-id="${escapeAnnotationId(id)}"]`)
        .forEach((element) => element.remove());
      if (entry !== undefined) {
        this.refreshPage(entry.page);
      } else {
        this.onChange();
      }
    } catch {
      this.showStatus(t("annotations.deleteFailed"));
    }
  }

  private openNote(
    annotation: NoteAnnotation,
    isNew: boolean,
    at: { x: number; y: number },
  ): void {
    const current = this.editor;
    if (current !== null) {
      // A dirty draft is only discarded by Save or the explicit Cancel button.
      if (this.editorIsDirty(current)) {
        current.textarea.focus();
        return;
      }
      this.closeEditor();
    }
    window.getSelection()?.removeAllRanges();

    const opener = document.activeElement instanceof Element ? document.activeElement : null;

    const element = document.createElement("section");
    element.className = "annotation-editor";
    element.setAttribute("role", "dialog");
    element.setAttribute("aria-label", t("annotations.noteEditor"));

    const header = document.createElement("div");
    header.className = "annotation-editor-header";

    const icon = document.createElement("span");
    icon.className = "annotation-editor-icon";
    icon.innerHTML = NOTE_ICON;

    const heading = document.createElement("strong");
    heading.className = "annotation-editor-heading";
    heading.textContent = t("annotations.noteEditor");

    const page = document.createElement("span");
    page.className = "annotation-editor-page";
    page.textContent = t("notes.page", { page: annotation.page });

    const close = document.createElement("button");
    close.type = "button";
    close.className = "annotation-editor-close";
    close.setAttribute("aria-label", t("annotations.closeNote"));
    close.title = t("annotations.closeNote");
    close.innerHTML = CLOSE_ICON;

    header.append(icon, heading, page, close);

    const textarea = document.createElement("textarea");
    textarea.className = "annotation-editor-text";
    textarea.value = annotation.text;
    textarea.rows = 3;
    textarea.setAttribute("aria-label", t("annotations.noteEditor"));
    textarea.placeholder = t("annotations.notePlaceholder");

    const error = document.createElement("p");
    error.className = "annotation-editor-error";
    error.setAttribute("role", "alert");
    error.hidden = true;

    const actions = document.createElement("div");
    actions.className = "annotation-editor-actions";

    const save = document.createElement("button");
    save.type = "button";
    save.className = "primary";
    save.textContent = t("settings.save");

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "danger-ghost";
    remove.innerHTML = `${TRASH_ICON}<span></span>`;
    (remove.querySelector("span") as HTMLSpanElement).textContent =
      t("annotations.deleteNote");
    remove.setAttribute("aria-label", t("annotations.deleteNote"));
    remove.hidden = isNew;

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("settings.cancel");

    actions.append(remove, cancel, save);
    element.append(header, textarea, error, actions);
    document.body.append(element);

    // Clamp with the real size so the redesign never pushes the editor
    // off-screen on small viewports.
    const bounds = element.getBoundingClientRect();
    const width = bounds.width || 300;
    const height = bounds.height || 220;
    element.style.left = `${Math.min(Math.max(8, at.x), Math.max(8, window.innerWidth - width - 8))}px`;
    element.style.top = `${Math.min(Math.max(8, at.y), Math.max(8, window.innerHeight - height - 8))}px`;

    this.editor = {
      element,
      heading,
      textarea,
      error,
      save,
      remove,
      cancel,
      close,
      annotation,
      isNew,
      opener,
    };

    textarea.addEventListener("input", () => {
      element.dataset.dirty = String(textarea.value !== annotation.text);
    });
    save.addEventListener("click", () => this.saveNote());
    remove.addEventListener("click", () => this.deleteNote());
    cancel.addEventListener("click", () => this.closeEditor());
    close.addEventListener("click", () => this.closeEditor());
    document
      .querySelector(`.annotation-note[data-annotation-id="${escapeAnnotationId(annotation.id)}"]`)
      ?.setAttribute("data-open", "true");
    textarea.focus();
  }

  private saveNote(): void {
    const editor = this.editor;
    if (editor === null) {
      return;
    }
    const id = editor.annotation.id;
    const text = editor.textarea.value.trim();
    editor.save.setAttribute("aria-busy", "true");
    editor.save.disabled = true;
    try {
      if (text.length === 0) {
        if (!editor.isNew) {
          this.store.remove(id);
        }
      } else {
        this.store.upsert({ ...editor.annotation, text });
      }
      const page = editor.annotation.page;
      this.closeEditor();
      this.clearStatus();
      this.refreshPage(page);
      // Success feedback: the marker for the saved note appears pulsing.
      document
        .querySelector<HTMLElement>(`.annotation-note[data-annotation-id="${escapeAnnotationId(id)}"]`)
        ?.focus({ preventScroll: true });
    } catch {
      // Keep the editor and its draft so the text can be retried.
      editor.save.removeAttribute("aria-busy");
      editor.save.disabled = false;
      editor.error.textContent = t("annotations.saveFailed");
      editor.error.hidden = false;
      this.showStatus(t("annotations.saveFailed"));
    }
  }

  private deleteNote(): void {
    const editor = this.editor;
    if (editor === null) {
      return;
    }
    // Destructive actions are guarded: the first click arms the button.
    if (editor.element.dataset.armed !== "true") {
      editor.element.dataset.armed = "true";
      editor.remove.classList.add("armed");
      const label = editor.remove.querySelector("span");
      if (label !== null) {
        label.textContent = t("annotations.confirmDelete");
      }
      editor.remove.setAttribute("aria-label", t("annotations.confirmDelete"));
      editor.remove.focus();
      return;
    }
    try {
      const opener = editor.opener;
      this.store.remove(editor.annotation.id);
      const page = editor.annotation.page;
      this.closeEditor();
      this.clearStatus();
      this.refreshPage(page);
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    } catch {
      editor.error.textContent = t("annotations.deleteFailed");
      editor.error.hidden = false;
    }
  }

  private disarmDelete(editor: NoteEditor): void {
    delete editor.element.dataset.armed;
    editor.remove.classList.remove("armed");
    const label = editor.remove.querySelector("span");
    if (label !== null) {
      label.textContent = t("annotations.deleteNote");
    }
    editor.remove.setAttribute("aria-label", t("annotations.deleteNote"));
  }

  private closeEditor(): void {
    const editor = this.editor;
    if (editor === null) {
      return;
    }
    document
      .querySelector(`.annotation-note[data-annotation-id="${escapeAnnotationId(editor.annotation.id)}"]`)
      ?.removeAttribute("data-open");
    editor.element.remove();
    this.editor = null;
    if (editor.opener instanceof HTMLElement && editor.opener.isConnected) {
      editor.opener.focus({ preventScroll: true });
    }
  }

  private editorIsDirty(editor: NoteEditor): boolean {
    return editor.textarea.value !== editor.annotation.text;
  }

  private readAnnotations(): Annotation[] {
    try {
      return this.store.read();
    } catch {
      this.showStatus(t("annotations.readFailed"));
      return [];
    }
  }

  private showStatus(message: string): void {
    this.status.textContent = message;
    this.status.hidden = false;
  }

  private clearStatus(): void {
    this.status.hidden = true;
  }
}

function modeKey(mode: Mode): StringKey {
  switch (mode) {
    case "note":
      return "annotations.note";
    case "ink":
      return "annotations.ink";
    case "erase":
      return "annotations.delete";
  }
}

function annotationAnchor(annotation: Annotation): Point {
  switch (annotation.type) {
    case "markup":
      return annotation.quads[0]?.[0] ?? { x: 0, y: 0 };
    case "note":
      return annotation;
    case "ink":
      return annotation.points[0] ?? { x: 0, y: 0 };
  }
}

function strokeLength(points: Array<{ x: number; y: number }>): number {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const point = points[index];
    if (previous !== undefined && point !== undefined) {
      length += Math.hypot(point.x - previous.x, point.y - previous.y);
    }
  }
  return length;
}

function svgElement<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, name);
}
