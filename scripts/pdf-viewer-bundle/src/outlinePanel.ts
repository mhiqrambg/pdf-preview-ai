import { t } from "./i18n";
import type { OutlineEntry } from "./pdfLoader";

export class OutlinePanel {
  private entries: OutlineEntry[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly goToPage: (page: number) => void,
  ) {
    root.addEventListener("click", (event) => {
      const label = (event.target as Element).closest<HTMLElement>("[data-outline-page]");
      if (label !== null) {
        this.goToPage(Number(label.dataset.outlinePage));
      }
    });
  }

  render(entries: OutlineEntry[]): void {
    this.entries = entries;
    this.root.replaceChildren();
    if (entries.length === 0) {
      const empty = document.createElement("p");
      empty.className = "panel-hint";
      empty.textContent = t("outline.empty");
      this.root.append(empty);
      return;
    }
    this.root.append(this.build(entries));
  }

  refreshLanguage(): void {
    this.render(this.entries);
  }

  private build(entries: OutlineEntry[]): HTMLElement {
    const list = document.createElement("ul");
    list.className = "outline-list";
    for (const entry of entries) {
      const item = document.createElement("li");
      item.className = "outline-item";
      const row = document.createElement("div");
      row.className = "outline-row";

      if (entry.children.length > 0) {
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "outline-toggle";
        toggle.setAttribute("aria-expanded", "true");
        toggle.setAttribute("aria-label", t("outline.toggle"));
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("viewBox", "0 0 16 16");
        icon.setAttribute("aria-hidden", "true");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "M6 4.5l4 3.5-4 3.5");
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", "currentColor");
        path.setAttribute("stroke-width", "1.5");
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("stroke-linejoin", "round");
        icon.append(path);
        toggle.append(icon);
        row.append(toggle);
      }

      const label = document.createElement(entry.page === null ? "span" : "button");
      label.className = "outline-label";
      label.textContent = entry.title;
      if (entry.page !== null && label instanceof HTMLButtonElement) {
        label.type = "button";
        label.dataset.outlinePage = String(entry.page);
        label.title = t("notes.page", { page: entry.page });
      }
      row.append(label);
      item.append(row);

      if (entry.children.length > 0) {
        const children = this.build(entry.children);
        const toggle = row.querySelector<HTMLButtonElement>(".outline-toggle");
        toggle?.addEventListener("click", () => {
          const open = toggle.getAttribute("aria-expanded") === "true";
          toggle.setAttribute("aria-expanded", String(!open));
          children.hidden = open;
        });
        item.append(children);
      }
      list.append(item);
    }
    return list;
  }
}
