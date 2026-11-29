import { t } from "./i18n";

export interface LibraryDocument {
  id: string;
  name: string;
  current: boolean;
}

type SortOrder = "name" | "recent";

// The workspace has no persisted collection: this panel lists the documents
// already open in the app and lets the reader jump between them.
export class LibraryPanel {
  private readonly list: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly sort: HTMLSelectElement;
  private readonly count: HTMLElement;
  private readonly empty: HTMLElement;
  private documents: LibraryDocument[] = [];
  private order: SortOrder = "name";

  constructor(
    private readonly root: HTMLElement,
    onActivate: (id: string) => void,
  ) {
    this.list = root.querySelector<HTMLElement>("#library-list")!;
    this.search = root.querySelector<HTMLInputElement>("#library-search")!;
    this.sort = root.querySelector<HTMLSelectElement>("#library-sort")!;
    this.count = root.querySelector<HTMLElement>("#library-count")!;
    this.empty = root.querySelector<HTMLElement>("#library-empty")!;
    this.search.addEventListener("input", () => this.render());
    this.sort.addEventListener("change", () => {
      this.order = this.sort.value === "recent" ? "recent" : "name";
      this.render();
    });
    this.list.addEventListener("click", (event) => {
      const item = (event.target as Element).closest<HTMLElement>(".library-item");
      if (item !== null && item.dataset.documentId !== undefined) {
        onActivate(item.dataset.documentId);
      }
    });
    this.render();
  }

  setDocuments(documents: LibraryDocument[]): void {
    this.documents = documents;
    this.render();
  }

  refreshLanguage(): void {
    this.sort.options[0]!.textContent = t("library.sortName");
    this.sort.options[1]!.textContent = t("library.sortRecent");
    this.render();
  }

  private render(): void {
    const query = this.search.value.trim().toLowerCase();
    const matches = this.documents.filter(
      (doc) => query.length === 0 || doc.name.toLowerCase().includes(query),
    );
    if (this.order === "recent") {
      // The open list is ordered by identity, so "current first" is the only
      // recency signal available without new storage.
      matches.sort((a, b) => Number(b.current) - Number(a.current));
    }
    this.list.replaceChildren();
    for (const doc of matches) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "library-item";
      item.dataset.documentId = doc.id;
      item.setAttribute("aria-current", String(doc.current));

      const title = document.createElement("span");
      title.className = "library-item-title";
      title.textContent = doc.name;
      title.title = doc.name;

      const meta = document.createElement("span");
      meta.className = "library-item-meta";
      meta.textContent = doc.current ? t("library.current") : t("library.open");

      item.append(title, meta);
      this.list.append(item);
    }
    this.count.textContent = t("library.count", { count: matches.length });
    this.empty.hidden = matches.length > 0;
  }
}
