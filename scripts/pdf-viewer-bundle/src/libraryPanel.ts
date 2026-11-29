import { t } from "./i18n";
import {
  addCollection,
  displayName,
  removeCollection,
  removeEntry,
  renameCollection,
  updateEntry,
  type LibraryData,
  type LibraryEntry,
} from "./libraryStore";

export interface LibraryDocument {
  id: string;
  name: string;
  current: boolean;
}

export interface LibraryPanelOptions {
  activate(id: string): void;
  onData(data: LibraryData): void;
  onSource(source: string): void;
}

type MenuItem = { label: string; run: () => void; danger?: boolean };

const RECENT_MS = 7 * 24 * 60 * 60 * 1000;
const SVG_NS = "http://www.w3.org/2000/svg";

function icon(path: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const shape = document.createElementNS(SVG_NS, "path");
  shape.setAttribute("d", path);
  shape.setAttribute("fill", "none");
  shape.setAttribute("stroke", "currentColor");
  shape.setAttribute("stroke-width", "1.4");
  shape.setAttribute("stroke-linecap", "round");
  shape.setAttribute("stroke-linejoin", "round");
  svg.append(shape);
  return svg;
}

const SOURCE_ICONS: Record<string, string> = {
  all: "M2.5 3.5h5l1.5 1.6h4.5v7.4h-11z",
  recent: "M8 2.8a5.2 5.2 0 1 0 5.2 5.2M8 4.8V8l2.4 1.5",
  favorites: "M8 2.6l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 11.3l-3.4 1.8.7-3.8L2.5 6.6l3.8-.5z",
  reading: "M2.5 3.5h11v9.5h-11zM8 3.5v9.5",
  collection: "M2.5 3.5h5l1.5 1.6h4.5v7.4h-11z",
};

const PDF_ICON = "M4 2.5h5.2L12.5 6v7.5H4zM9 2.8V6h3.2";

export class LibraryPanel {
  private readonly sources: HTMLElement;
  private readonly openList: HTMLElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly sort: HTMLSelectElement;
  private readonly menu: HTMLElement;
  private data: LibraryData = { entries: [], collections: [] };
  private documents: LibraryDocument[] = [];
  private source = "all";
  private query = "";
  private sortBy: "recent" | "name" = "recent";

  constructor(
    root: HTMLElement,
    private readonly options: LibraryPanelOptions,
  ) {
    this.sources = root.querySelector<HTMLElement>("#library-sources")!;
    this.openList = root.querySelector<HTMLElement>("#open-documents")!;
    this.list = root.querySelector<HTMLElement>("#library-list")!;
    this.empty = root.querySelector<HTMLElement>("#library-empty")!;
    this.search = root.querySelector<HTMLInputElement>("#library-search")!;
    this.sort = root.querySelector<HTMLSelectElement>("#library-sort")!;
    this.menu = root.querySelector<HTMLElement>("#library-menu")!;

    this.search.addEventListener("input", () => {
      this.query = this.search.value.trim().toLowerCase();
      this.renderList();
    });
    this.sort.addEventListener("change", () => {
      this.sortBy = this.sort.value === "name" ? "name" : "recent";
      this.renderList();
    });
    this.sources.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLElement>("[data-library-source]");
      if (button !== null) {
        this.setSource(button.dataset.librarySource ?? "all");
        this.options.onSource(this.source);
      }
    });
    this.sources.addEventListener("contextmenu", (event) => {
      const row = (event.target as Element).closest<HTMLElement>("[data-collection-id]");
      if (row === null) {
        return;
      }
      event.preventDefault();
      this.showCollectionMenu(row.dataset.collectionId!, row, event.clientX, event.clientY);
    });
    this.list.addEventListener("click", (event) => {
      const row = (event.target as Element).closest<HTMLElement>("[data-library-open]");
      if (row !== null) {
        this.options.activate(row.dataset.libraryOpen!);
      }
    });
    this.list.addEventListener("contextmenu", (event) => {
      const row = (event.target as Element).closest<HTMLElement>(".library-entry");
      if (row === null) {
        return;
      }
      event.preventDefault();
      this.showEntryMenu(row.dataset.digest!, row, event.clientX, event.clientY);
    });
    this.openList.addEventListener("click", (event) => {
      const row = (event.target as Element).closest<HTMLElement>("[data-open-document]");
      if (row !== null) {
        this.options.activate(row.dataset.openDocument!);
      }
    });
    document.addEventListener("pointerdown", (event) => {
      if (!this.menu.hidden && !this.menu.contains(event.target as Node)) {
        this.hideMenu();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !this.menu.hidden) {
        this.hideMenu();
      }
    });
    window.addEventListener("resize", () => this.hideMenu());
  }

  setData(data: LibraryData): void {
    this.data = data;
    this.renderSources();
    this.renderList();
  }

  setOpenDocuments(documents: LibraryDocument[]): void {
    this.documents = documents;
    this.renderOpen();
  }

  setSource(source: string): void {
    this.source = source;
    this.renderSources();
    this.renderList();
  }

  refreshLanguage(): void {
    this.renderSources();
    this.renderOpen();
    this.renderList();
  }

  private commit(data: LibraryData): void {
    this.data = data;
    this.options.onData(data);
    this.renderSources();
    this.renderList();
  }

  private isReading(entry: LibraryEntry): boolean {
    return entry.pages > 0 && entry.progress > 1 && entry.progress < entry.pages;
  }

  private visibleEntries(): LibraryEntry[] {
    const matches = this.data.entries.filter((entry) => {
      if (this.query.length > 0 && !displayName(entry).toLowerCase().includes(this.query)) {
        return false;
      }
      if (this.source === "recent") {
        return Date.now() - entry.lastOpened < RECENT_MS;
      }
      if (this.source === "favorites") {
        return entry.favorite;
      }
      if (this.source === "reading") {
        return this.isReading(entry);
      }
      if (this.source.startsWith("collection:")) {
        return entry.collection === this.source.slice("collection:".length);
      }
      return true;
    });
    const order = this.sortBy === "name"
      ? (left: LibraryEntry, right: LibraryEntry) => displayName(left).localeCompare(displayName(right))
      : (left: LibraryEntry, right: LibraryEntry) => right.lastOpened - left.lastOpened;
    return [...matches].sort(order);
  }

  private sourceLabel(source: string): string {
    if (source.startsWith("collection:")) {
      const id = source.slice("collection:".length);
      return this.data.collections.find((collection) => collection.id === id)?.name ?? t("library.collections");
    }
    return t(
      source === "recent"
        ? "library.recent"
        : source === "favorites"
          ? "library.favorites"
          : source === "reading"
            ? "library.reading"
            : "library.allDocuments",
    );
  }

  private renderSources(): void {
    this.sources.replaceChildren();
    const row = (source: string, label: string, count: number): HTMLElement => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "library-source";
      button.dataset.librarySource = source;
      button.setAttribute("aria-current", String(this.source === source));
      button.append(icon(SOURCE_ICONS[source.startsWith("collection:") ? "collection" : source] ?? SOURCE_ICONS.all!));
      const name = document.createElement("span");
      name.className = "library-source-name";
      name.textContent = label;
      const total = document.createElement("span");
      total.className = "library-source-count";
      total.textContent = String(count);
      button.append(name, total);
      return button;
    };
    const count = (predicate: (entry: LibraryEntry) => boolean) =>
      this.data.entries.filter(predicate).length;

    this.sources.append(
      row("all", t("library.allDocuments"), this.data.entries.length),
      row("recent", t("library.recent"), count((entry) => Date.now() - entry.lastOpened < RECENT_MS)),
      row("favorites", t("library.favorites"), count((entry) => entry.favorite)),
      row("reading", t("library.reading"), count((entry) => this.isReading(entry))),
    );

    const head = document.createElement("div");
    head.className = "library-sources-head";
    head.textContent = t("library.collections");
    this.sources.append(head);

    for (const collection of this.data.collections) {
      const button = row(
        `collection:${collection.id}`,
        collection.name,
        count((entry) => entry.collection === collection.id),
      );
      button.dataset.collectionId = collection.id;
      button.classList.add("library-source-collection");
      this.sources.append(button);
    }

    const add = document.createElement("button");
    add.type = "button";
    add.className = "library-source-add";
    add.dataset.libraryNewCollection = "true";
    add.append(icon("M8 3.5v9M3.5 8h9"), document.createTextNode(t("library.newCollection")));
    add.addEventListener("click", () => this.startNewCollection(add));
    this.sources.append(add);
  }

  private startNewCollection(after: HTMLElement): void {
    const input = this.inlineInput(t("library.newCollection"), after);
    let settled = false;
    const finish = (commit: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      const name = input.value.trim();
      input.remove();
      after.hidden = false;
      if (!commit || name.length === 0) {
        return;
      }
      const result = addCollection(this.data, name);
      this.source = `collection:${result.id}`;
      this.options.onSource(this.source);
      this.commit(result.data);
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        finish(true);
      } else if (event.key === "Escape") {
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    after.hidden = true;
    input.focus();
  }

  private inlineInput(value: string, after: HTMLElement): HTMLInputElement {
    const input = document.createElement("input");
    input.className = "library-inline-input";
    input.value = value;
    after.after(input);
    return input;
  }

  private renderOpen(): void {
    this.openList.replaceChildren();
    this.openList.hidden = this.documents.length === 0;
    if (this.documents.length === 0) {
      return;
    }
    const head = document.createElement("div");
    head.className = "library-sources-head";
    head.textContent = t("library.openNow");
    this.openList.append(head);
    for (const item of this.documents) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "library-open-document";
      button.dataset.openDocument = item.id;
      button.setAttribute("aria-current", String(item.current));
      button.append(icon(PDF_ICON));
      const name = document.createElement("span");
      name.className = "library-source-name";
      name.textContent = item.name;
      name.title = item.name;
      button.append(name);
      this.openList.append(button);
    }
  }

  private renderList(): void {
    this.list.replaceChildren();
    const entries = this.visibleEntries();
    this.empty.hidden = entries.length > 0;
    this.empty.textContent = this.data.entries.length === 0
      ? t("library.empty")
      : t("library.noMatches");
    if (entries.length === 0) {
      return;
    }
    const head = document.createElement("div");
    head.className = "library-list-head";
    head.textContent = this.sourceLabel(this.source);
    this.list.append(head);
    for (const entry of entries) {
      this.list.append(this.entryRow(entry));
    }
  }

  private entryRow(entry: LibraryEntry): HTMLElement {
    const row = document.createElement("div");
    row.className = "library-entry";
    row.dataset.digest = entry.digest;

    const main = document.createElement("button");
    main.type = "button";
    main.className = "library-entry-main";
    main.dataset.libraryOpen = entry.digest;
    main.append(icon(PDF_ICON));

    const text = document.createElement("span");
    text.className = "library-entry-text";
    const title = document.createElement("span");
    title.className = "library-entry-title";
    title.textContent = displayName(entry);
    title.title = entry.name;
    const meta = document.createElement("span");
    meta.className = "library-entry-meta";
    meta.textContent = entry.progress > 1 && entry.progress < entry.pages
      ? t("library.progress", { page: entry.progress, pages: entry.pages })
      : t("library.pageCount", { count: entry.pages });
    text.append(title, meta);
    main.append(text);
    if (entry.favorite) {
      const star = icon(SOURCE_ICONS.favorites!);
      star.classList.add("library-entry-star");
      main.append(star);
    }

    const more = document.createElement("button");
    more.type = "button";
    more.className = "library-entry-more";
    more.setAttribute("aria-label", t("library.moreActions"));
    more.textContent = "⋯";
    more.addEventListener("click", (event) => {
      event.stopPropagation();
      const box = more.getBoundingClientRect();
      this.showEntryMenu(entry.digest, row, box.left, box.bottom + 4);
    });

    row.append(main, more);
    return row;
  }

  private entry(digest: string): LibraryEntry | undefined {
    return this.data.entries.find((entry) => entry.digest === digest);
  }

  private showEntryMenu(digest: string, row: HTMLElement, x: number, y: number): void {
    const entry = this.entry(digest);
    if (entry === undefined) {
      return;
    }
    const items: MenuItem[] = [
      { label: t("library.open"), run: () => this.options.activate(entry.digest) },
      { label: t("library.rename"), run: () => this.startRename(entry, row) },
      {
        label: entry.favorite ? t("library.unfavorite") : t("library.favorite"),
        run: () => this.commit(updateEntry(this.data, entry.digest, { favorite: !entry.favorite })),
      },
    ];
    if (this.data.collections.length > 0) {
      items.push({ label: t("library.moveTo"), run: () => this.showMoveMenu(entry, x, y) });
    }
    items.push({
      label: t("library.remove"),
      danger: true,
      run: () => this.commit(removeEntry(this.data, entry.digest)),
    });
    this.showMenu(items, x, y);
  }

  private showMoveMenu(entry: LibraryEntry, x: number, y: number): void {
    const items: MenuItem[] = this.data.collections.map((collection) => ({
      label: collection.name,
      run: () => this.commit(updateEntry(this.data, entry.digest, { collection: collection.id })),
    }));
    if (entry.collection.length > 0) {
      items.push({
        label: t("library.noCollection"),
        run: () => this.commit(updateEntry(this.data, entry.digest, { collection: "" })),
      });
    }
    this.showMenu(items, x, y);
  }

  private showCollectionMenu(id: string, row: HTMLElement, x: number, y: number): void {
    const collection = this.data.collections.find((item) => item.id === id);
    if (collection === undefined) {
      return;
    }
    this.showMenu([
      { label: t("library.rename"), run: () => this.startRenameCollection(collection.id, collection.name, row) },
      {
        label: t("library.deleteCollection"),
        danger: true,
        run: () => this.showMenu([
          {
            label: t("library.deleteCollectionConfirm", { name: collection.name }),
            danger: true,
            run: () => {
              const next = removeCollection(this.data, collection.id);
              if (this.source === `collection:${collection.id}`) {
                this.source = "all";
                this.options.onSource(this.source);
              }
              this.commit(next);
            },
          },
          { label: t("library.cancel"), run: () => this.hideMenu() },
        ], x, y),
      },
    ], x, y);
  }

  private startRename(entry: LibraryEntry, row: HTMLElement): void {
    const text = row.querySelector<HTMLElement>(".library-entry-title");
    if (text === null) {
      return;
    }
    const input = document.createElement("input");
    input.className = "library-rename";
    input.value = displayName(entry);
    input.setAttribute("aria-label", t("library.rename"));
    text.replaceWith(input);
    input.focus();
    input.select();
    let settled = false;
    const finish = (commit: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      const value = input.value.trim();
      input.replaceWith(text);
      if (!commit) {
        return;
      }
      this.commit(updateEntry(this.data, entry.digest, { title: value }));
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        finish(true);
      } else if (event.key === "Escape") {
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
  }

  private startRenameCollection(id: string, name: string, row: HTMLElement): void {
    const input = document.createElement("input");
    input.className = "library-rename";
    input.value = name;
    input.setAttribute("aria-label", t("library.rename"));
    row.replaceWith(input);
    input.focus();
    input.select();
    let settled = false;
    const finish = (commit: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      const value = input.value.trim();
      if (commit && value.length > 0) {
        this.commit(renameCollection(this.data, id, value));
      } else {
        input.replaceWith(row);
      }
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        finish(true);
      } else if (event.key === "Escape") {
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
  }

  private showMenu(items: MenuItem[], x: number, y: number): void {
    this.menu.replaceChildren();
    for (const item of items) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "library-menu-item";
      button.textContent = item.label;
      if (item.danger === true) {
        button.classList.add("is-danger");
      }
      button.addEventListener("click", () => {
        this.hideMenu();
        item.run();
      });
      this.menu.append(button);
    }
    this.menu.hidden = false;
    this.menu.style.left = `${Math.min(x, window.innerWidth - 200)}px`;
    this.menu.style.top = `${Math.min(y, window.innerHeight - 12 - items.length * 32)}px`;
  }

  private hideMenu(): void {
    this.menu.hidden = true;
  }
}
