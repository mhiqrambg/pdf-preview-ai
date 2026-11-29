export interface FindMatches {
  matches: number;
  current: number;
}

export interface FindSource {
  pageText(): Promise<string[]>;
  ensurePage(pageNumber: number): Promise<void>;
  pageElement(pageNumber: number): HTMLElement | null;
}

export function matchOffsets(text: string, query: string): number[] {
  if (query.length === 0) {
    return [];
  }
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  const offsets: number[] = [];
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) {
      return offsets;
    }
    offsets.push(index);
    from = index + needle.length;
  }
}

export class FindController {
  private marks: HTMLElement[] = [];
  private readonly originals = new Map<HTMLElement, string>();
  private current = -1;
  private query = "";
  private occurrences: number[] = [];
  private index = -1;
  private token = 0;
  private navigation = 0;

  constructor(
    private readonly pages: HTMLElement,
    private readonly source?: FindSource,
    private readonly onMatches?: (matches: number) => void,
  ) {}

  async search(query: string): Promise<FindMatches> {
    const token = ++this.token;
    this.clearMarks();
    this.query = query;
    this.occurrences = [];
    this.index = -1;
    this.onMatches?.(0);
    if (query.length === 0) {
      return { matches: 0, current: 0 };
    }

    if (this.source === undefined) {
      this.mark(this.pages);
      if (this.marks.length === 0) {
        return { matches: 0, current: 0 };
      }
      return this.focus(0);
    }

    const texts = await this.source.pageText();
    if (token !== this.token) {
      return this.result();
    }
    texts.forEach((text, position) => {
      const count = matchOffsets(text, query).length;
      for (let occurrence = 0; occurrence < count; occurrence += 1) {
        this.occurrences.push(position + 1);
      }
    });
    if (this.occurrences.length === 0) {
      return { matches: 0, current: 0 };
    }
    this.index = 0;
    this.onMatches?.(this.occurrences.length);
    await this.show(0, token);
    return this.result();
  }

  async next(): Promise<FindMatches> {
    if (this.source === undefined) {
      return this.focus(this.current + 1);
    }
    if (this.occurrences.length === 0) {
      return this.result();
    }
    this.index = (this.index + 1) % this.occurrences.length;
    await this.show(this.index, this.token);
    return this.result();
  }

  async previous(): Promise<FindMatches> {
    if (this.source === undefined) {
      return this.focus(this.current - 1);
    }
    if (this.occurrences.length === 0) {
      return this.result();
    }
    this.index = (this.index - 1 + this.occurrences.length) % this.occurrences.length;
    await this.show(this.index, this.token);
    return this.result();
  }

  clear(): void {
    this.token += 1;
    this.clearMarks();
    this.occurrences = [];
    this.index = -1;
    this.query = "";
    this.onMatches?.(0);
  }

  private result(): FindMatches {
    if (this.source !== undefined) {
      return { matches: this.occurrences.length, current: this.index + 1 };
    }
    return { matches: this.marks.length, current: this.current + 1 };
  }

  // Rendered-page fallback: mark every matching span that currently exists.
  private mark(container: HTMLElement): void {
    if (this.query.length === 0) {
      return;
    }
    // shortcut: a phrase split across spans or lines is not marked; the page
    // index still finds its page, so navigation stays document-wide.
    for (const span of container.querySelectorAll<HTMLElement>(".textLayer span")) {
      if (span.childElementCount > 0) {
        continue;
      }
      const text = span.textContent ?? "";
      const offsets = matchOffsets(text, this.query);
      if (offsets.length === 0) {
        continue;
      }
      this.originals.set(span, text);
      const fragment = document.createDocumentFragment();
      let last = 0;
      for (const offset of offsets) {
        fragment.append(text.slice(last, offset));
        const mark = document.createElement("mark");
        mark.className = "find-hit";
        mark.textContent = text.slice(offset, offset + this.query.length);
        fragment.append(mark);
        this.marks.push(mark);
        last = offset + this.query.length;
      }
      fragment.append(text.slice(last));
      span.replaceChildren(fragment);
    }
  }

  private focus(index: number): FindMatches {
    if (this.marks.length === 0) {
      return { matches: 0, current: 0 };
    }
    const target = (index + this.marks.length) % this.marks.length;
    this.marks.forEach((mark, position) => {
      mark.classList.toggle("is-current", position === target);
    });
    this.current = target;
    this.marks[target]?.scrollIntoView?.({ block: "center" });
    return { matches: this.marks.length, current: target + 1 };
  }

  private async show(index: number, token: number): Promise<void> {
    const source = this.source;
    const pageNumber = this.occurrences[index];
    if (source === undefined || pageNumber === undefined) {
      return;
    }
    const navigation = (this.navigation += 1);
    const local = this.occurrences
      .slice(0, index)
      .filter((candidate) => candidate === pageNumber)
      .length;
    await source.ensurePage(pageNumber);
    // A search and the next/previous press that follows it can both be in
    // flight; only the newest one may take the reader to its page.
    if (token !== this.token || navigation !== this.navigation) {
      return;
    }
    const element = source.pageElement(pageNumber);
    if (element === null) {
      return;
    }
    this.clearMarks();
    this.mark(element);
    if (this.marks.length === 0) {
      // The page contains the text only across span boundaries; still take
      // the reader there instead of stopping on an unmarked page.
      element.scrollIntoView({ block: "start" });
      return;
    }
    const target = this.marks[Math.min(local, this.marks.length - 1)];
    this.marks.forEach((mark) => {
      mark.classList.toggle("is-current", mark === target);
    });
    target?.scrollIntoView?.({ block: "center" });
  }

  private clearMarks(): void {
    for (const [span, text] of this.originals) {
      span.textContent = text;
    }
    this.originals.clear();
    this.marks = [];
    this.current = -1;
  }
}
