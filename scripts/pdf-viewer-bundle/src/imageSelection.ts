import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";

if (typeof window !== "undefined") {
  GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.min.mjs", window.location.href).href;
}

export interface PageSize {
  width: number;
  height: number;
}

export interface PageRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CapturedArea {
  dataUrl: string;
  pageNumber: number;
}

export const MAX_IMAGE_SIDE = 1600;

export function normalizeRegion(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  page: PageSize,
): PageRegion | null {
  const left = clamp(Math.min(startX, endX), 0, page.width);
  const right = clamp(Math.max(startX, endX), 0, page.width);
  const top = clamp(Math.min(startY, endY), 0, page.height);
  const bottom = clamp(Math.max(startY, endY), 0, page.height);
  if (right - left < 8 || bottom - top < 8) {
    return null;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function cropPageRegion(
  canvas: HTMLCanvasElement,
  pageWidth: number,
  region: PageRegion,
  maxSide = MAX_IMAGE_SIDE,
): string | null {
  if (canvas.width === 0 || canvas.height === 0 || pageWidth <= 0) {
    return null;
  }
  const scale = canvas.width / pageWidth;
  const sourceX = Math.round(region.x * scale);
  const sourceY = Math.round(region.y * scale);
  const sourceWidth = Math.round(region.width * scale);
  const sourceHeight = Math.round(region.height * scale);
  if (sourceWidth < 1 || sourceHeight < 1) {
    return null;
  }

  const outputScale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const output = document.createElement("canvas");
  output.width = Math.max(1, Math.round(sourceWidth * outputScale));
  output.height = Math.max(1, Math.round(sourceHeight * outputScale));
  const context = output.getContext("2d");
  if (context === null) {
    return null;
  }
  // PDF pages are white; painting the background keeps JPEG from showing black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, output.width, output.height);
  context.drawImage(
    canvas,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    output.width,
    output.height,
  );
  return output.toDataURL("image/jpeg", 0.85);
}

export async function imageFileDataUrl(
  file: File,
  maxSide = MAX_IMAGE_SIDE,
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new Error("Canvas is unavailable.");
    }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    bitmap.close();
  }
}

export async function pdfPageDataUrl(
  file: File,
  maxSide = MAX_IMAGE_SIDE,
): Promise<string> {
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await task.promise;
  try {
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2, maxSide / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new Error("Canvas is unavailable.");
    }
    // PDF pages are white; paint it so JPEG has no black background.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    await task.destroy();
  }
}

export class ImageSelectionController {
  private active = false;
  private page: HTMLElement | null = null;
  private origin: { x: number; y: number } | null = null;
  private marquee: HTMLElement | null = null;

  constructor(
    private readonly pages: HTMLElement,
    private readonly onCapture: (area: CapturedArea) => void,
  ) {}

  get isActive(): boolean {
    return this.active;
  }

  start(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    document.body.classList.add("is-image-capturing");
    this.pages.addEventListener("pointerdown", this.handlePointerDown);
    document.addEventListener("pointermove", this.handlePointerMove);
    document.addEventListener("pointerup", this.handlePointerUp);
    document.addEventListener("pointercancel", this.handlePointerCancel);
    document.addEventListener("keydown", this.handleKeyDown);
  }

  cancel(): void {
    this.finish();
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return;
    }
    const page = (event.target as Element).closest<HTMLElement>(".pdf-page");
    if (page === null) {
      return;
    }
    event.preventDefault();
    this.page = page;
    this.origin = { x: event.clientX, y: event.clientY };
    this.moveMarquee(event.clientX, event.clientY);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.origin === null) {
      return;
    }
    event.preventDefault();
    this.moveMarquee(event.clientX, event.clientY);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (this.origin === null || this.page === null) {
      this.finish();
      return;
    }
    const page = this.page;
    const origin = this.origin;
    const bounds = page.getBoundingClientRect();
    const canvas = page.querySelector<HTMLCanvasElement>("canvas");
    const region = normalizeRegion(
      origin.x - bounds.left,
      origin.y - bounds.top,
      event.clientX - bounds.left,
      event.clientY - bounds.top,
      { width: bounds.width, height: bounds.height },
    );
    this.finish();

    if (region === null || canvas === null) {
      return;
    }
    const dataUrl = cropPageRegion(canvas, bounds.width, region);
    if (dataUrl === null) {
      return;
    }
    this.onCapture({
      dataUrl,
      pageNumber: Number(page.dataset.pageNumber ?? 1),
    });
  };

  private readonly handlePointerCancel = (): void => {
    this.finish();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      this.finish();
    }
  };

  private moveMarquee(clientX: number, clientY: number): void {
    if (this.page === null || this.origin === null) {
      return;
    }
    if (this.marquee === null) {
      this.marquee = document.createElement("div");
      this.marquee.className = "image-marquee";
      document.body.append(this.marquee);
    }
    const bounds = this.page.getBoundingClientRect();
    const left = clamp(Math.min(this.origin.x, clientX), bounds.left, bounds.right);
    const right = clamp(Math.max(this.origin.x, clientX), bounds.left, bounds.right);
    const top = clamp(Math.min(this.origin.y, clientY), bounds.top, bounds.bottom);
    const bottom = clamp(Math.max(this.origin.y, clientY), bounds.top, bounds.bottom);
    this.marquee.style.left = `${left}px`;
    this.marquee.style.top = `${top}px`;
    this.marquee.style.width = `${right - left}px`;
    this.marquee.style.height = `${bottom - top}px`;
  }

  private finish(): void {
    this.active = false;
    this.page = null;
    this.origin = null;
    this.marquee?.remove();
    this.marquee = null;
    document.body.classList.remove("is-image-capturing");
    this.pages.removeEventListener("pointerdown", this.handlePointerDown);
    document.removeEventListener("pointermove", this.handlePointerMove);
    document.removeEventListener("pointerup", this.handlePointerUp);
    document.removeEventListener("pointercancel", this.handlePointerCancel);
    document.removeEventListener("keydown", this.handleKeyDown);
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
