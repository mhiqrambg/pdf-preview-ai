import { HIGHLIGHT_HEX, type Annotation, type MarkupAnnotation } from "./annotations";
import { t } from "./i18n";

export interface Provenance {
  name: string;
  pageCount: number;
  digest: string | null;
}

const KIND_LABEL = {
  highlight: "annotations.highlight",
  underline: "annotations.underline",
  strikethrough: "annotations.strikethrough",
} as const;

function isMarkup(annotation: Annotation): annotation is MarkupAnnotation {
  return annotation.type === "markup";
}

// Provenance and Extracts are read-only views of data the viewer already has:
// the document identity and the marked-up text. They never write anything.
export class Inspector {
  constructor(
    private readonly root: HTMLElement,
    private readonly goToPage: (page: number) => void,
    private readonly onTitle: (id: string, title: string) => void = () => {},
  ) {
    this.root.addEventListener("click", (event) => {
      const target = event.target as Element;
      const go = target.closest<HTMLElement>("[data-extract-page]");
      if (go !== null) {
        this.goToPage(Number(go.dataset.extractPage));
        return;
      }
      const copy = target.closest<HTMLElement>("[data-extract-copy]");
      if (copy !== null) {
        void navigator.clipboard?.writeText(copy.dataset.extractCopy ?? "");
        const label = copy.querySelector("span");
        if (label !== null) {
          label.textContent = t("library.copied");
          window.setTimeout(() => {
            label.textContent = t("library.copy");
          }, 1200);
        }
      }
    });
  }

  renderProvenance(provenance: Provenance): void {
    const body = this.root.querySelector<HTMLElement>("#info-panel");
    if (body === null) {
      return;
    }
    body.replaceChildren();
    const rows: Array<[string, string]> = [
      [t("library.name"), provenance.name],
      [
        t("library.pages"),
        provenance.pageCount === 1
          ? t("library.onePage")
          : t("library.pageCount", { count: provenance.pageCount }),
      ],
    ];
    if (provenance.digest !== null) {
      rows.push([t("library.identity"), `${provenance.digest.slice(0, 12)}…`]);
    }
    const list = document.createElement("dl");
    list.className = "info-list";
    for (const [label, value] of rows) {
      const term = document.createElement("dt");
      term.textContent = label;
      const detail = document.createElement("dd");
      detail.textContent = value;
      detail.title = value;
      list.append(term, detail);
    }
    const note = document.createElement("p");
    note.className = "panel-hint";
    note.textContent = t("library.localOnly");
    body.append(list, note);
  }

  renderExtracts(annotations: Annotation[]): void {
    const body = this.root.querySelector<HTMLElement>("#extracts-panel");
    if (body === null) {
      return;
    }
    body.replaceChildren();
    const marks = annotations.filter(isMarkup);
    if (marks.length === 0) {
      const empty = document.createElement("p");
      empty.className = "panel-hint";
      empty.textContent = t("library.noExtracts");
      body.append(empty);
      return;
    }
    const order = [...marks].sort((a, b) => a.page - b.page);
    for (const mark of order) {
      const item = document.createElement("article");
      item.className = "extract-item";

      const title = document.createElement("input");
      title.type = "text";
      title.className = "extract-title";
      title.value = mark.title ?? "";
      title.placeholder = t("library.addTitle");
      title.setAttribute("aria-label", t("library.extractTitle"));
      title.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          title.blur();
        } else if (event.key === "Escape") {
          title.value = mark.title ?? "";
          title.blur();
        }
      });
      title.addEventListener("change", () => this.onTitle(mark.id, title.value.trim()));

      const head = document.createElement("div");
      head.className = "extract-head";
      if (mark.kind === "highlight") {
        const swatch = document.createElement("span");
        swatch.className = "extract-color";
        swatch.style.setProperty("--swatch", HIGHLIGHT_HEX[mark.color ?? "yellow"]);
        swatch.setAttribute("aria-hidden", "true");
        head.append(swatch);
      }
      const kind = document.createElement("span");
      kind.className = "extract-kind";
      kind.dataset.kind = mark.kind;
      kind.textContent = t(KIND_LABEL[mark.kind]);
      const page = document.createElement("button");
      page.type = "button";
      page.className = "extract-page";
      page.dataset.extractPage = String(mark.page);
      page.textContent = t("notes.page", { page: mark.page });
      head.append(kind, page);

      const quote = document.createElement("p");
      quote.className = "extract-quote";
      quote.textContent = mark.quote ?? t("library.noQuote");

      const actions = document.createElement("div");
      actions.className = "extract-actions";
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "extract-copy";
      copy.dataset.extractCopy = mark.quote ?? "";
      copy.disabled = mark.quote === undefined;
      const label = document.createElement("span");
      label.textContent = t("library.copy");
      copy.append(label);
      actions.append(copy);

      item.append(title, head, quote, actions);
      body.append(item);
    }
  }
}
