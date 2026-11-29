import { t } from "./i18n";

export interface ThumbnailSource {
  drawThumbnail(pageNumber: number, canvas: HTMLCanvasElement, width: number): Promise<void>;
  goToPage(pageNumber: number): void;
}

const THUMBNAIL_WIDTH = 150;

// The left column is a page list: one thumbnail per page, drawn only when it
// scrolls into view so a 500-page document does not render 500 canvases.
export class ThumbnailPanel {
  private readonly list: HTMLElement;
  private readonly count: HTMLElement | null;
  private readonly empty: HTMLElement;
  private readonly observer: IntersectionObserver | null;
  private buttons: HTMLButtonElement[] = [];
  private pageCount = 0;
  private current = 1;

  constructor(
    root: HTMLElement,
    private readonly source: ThumbnailSource,
  ) {
    this.list = root.querySelector<HTMLElement>("#thumbnail-list")!;
    this.count = root.querySelector<HTMLElement>("#thumbnail-count");
    this.empty = root.querySelector<HTMLElement>("#thumbnail-empty")!;
    this.observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            continue;
          }
          this.observer?.unobserve(entry.target);
          const canvas = entry.target.querySelector("canvas");
          if (canvas === null) {
            continue;
          }
          const page = Number((entry.target as HTMLElement).dataset.thumbnailPage);
          void this.source.drawThumbnail(page, canvas, THUMBNAIL_WIDTH).catch(() => {});
        }
      },
      { root: this.list, rootMargin: "240px 0px" },
    );
    this.list.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLElement>("[data-thumbnail-page]");
      if (button !== null) {
        this.source.goToPage(Number(button.dataset.thumbnailPage));
      }
    });
  }

  reset(): void {
    this.observer?.disconnect();
    this.buttons = [];
    this.list.replaceChildren();
    this.pageCount = 0;
    this.current = 1;
    this.setChrome();
  }

  setDocument(pageCount: number): void {
    if (pageCount === this.pageCount) {
      return;
    }
    this.reset();
    this.pageCount = pageCount;
    for (let page = 1; page <= pageCount; page += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "thumbnail";
      button.dataset.thumbnailPage = String(page);
      button.setAttribute("aria-label", t("notes.page", { page }));
      const number = document.createElement("span");
      number.className = "thumbnail-number";
      number.textContent = String(page);
      button.append(document.createElement("canvas"), number);
      this.list.append(button);
      this.buttons.push(button);
      if (this.observer === null) {
        void this.source.drawThumbnail(page, button.querySelector("canvas")!, THUMBNAIL_WIDTH).catch(() => {});
      } else {
        this.observer.observe(button);
      }
    }
    this.setChrome();
    this.setCurrent(this.current);
  }

  setCurrent(page: number): void {
    if (page === this.current && this.buttons.some((button) => button.getAttribute("aria-current") === "true")) {
      return;
    }
    this.current = page;
    for (const [index, button] of this.buttons.entries()) {
      button.setAttribute("aria-current", String(index + 1 === page));
    }
    this.buttons[page - 1]?.scrollIntoView?.({ block: "nearest" });
  }

  refreshLanguage(): void {
    this.setChrome();
    for (const [index, button] of this.buttons.entries()) {
      button.setAttribute("aria-label", t("notes.page", { page: index + 1 }));
    }
  }

  private setChrome(): void {
    if (this.count !== null) {
      this.count.textContent = this.pageCount > 0 ? String(this.pageCount) : "";
    }
    this.empty.hidden = this.pageCount > 0;
    this.empty.textContent = t("library.noPages");
  }
}
