// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { FindController, matchOffsets, type FindSource } from "./find";

describe("matchOffsets", () => {
  it("finds every occurrence case-insensitively", () => {
    expect(matchOffsets("PDF pdf Pdf", "pdf")).toEqual([0, 4, 8]);
  });

  it("does not overlap occurrences", () => {
    expect(matchOffsets("aaaa", "aa")).toEqual([0, 2]);
  });

  it("returns nothing for an empty query", () => {
    expect(matchOffsets("text", "")).toEqual([]);
  });
});

function pagesWithSpans(...texts: string[]): HTMLElement {
  const pages = document.createElement("div");
  for (const text of texts) {
    const layer = document.createElement("div");
    layer.className = "textLayer";
    const span = document.createElement("span");
    span.textContent = text;
    layer.append(span);
    pages.append(layer);
  }
  return pages;
}

function pagedDocument(...texts: string[]): {
  pages: HTMLElement;
  source: FindSource;
  ensured: number[];
} {
  const pages = document.createElement("div");
  const ensured: number[] = [];
  texts.forEach((text, index) => {
    const section = document.createElement("section");
    section.className = "pdf-page";
    section.dataset.pageNumber = String(index + 1);
    const layer = document.createElement("div");
    layer.className = "textLayer";
    const span = document.createElement("span");
    span.textContent = text;
    layer.append(span);
    section.append(layer);
    pages.append(section);
  });
  return {
    pages,
    ensured,
    source: {
      pageText: async () => texts,
      ensurePage: async (pageNumber) => {
        ensured.push(pageNumber);
      },
      pageElement: (pageNumber) => pages.querySelector(`[data-page-number="${pageNumber}"]`),
    },
  };
}

describe("FindController", () => {
  it("navigates matches on pages that are rendered on demand", async () => {
    const { pages, source, ensured } = pagedDocument(
      "the PDF",
      "another PDF here",
      "nothing on this page",
    );
    const find = new FindController(pages, source);

    expect(await find.search("pdf")).toEqual({ matches: 2, current: 1 });
    expect(ensured).toEqual([1]);
    expect(pages.querySelectorAll("mark.find-hit")).toHaveLength(1);
    expect(pages.querySelector(".is-current")?.textContent).toBe("PDF");

    expect(await find.next()).toEqual({ matches: 2, current: 2 });
    expect(ensured).toEqual([1, 2]);
    expect(pages.querySelector('[data-page-number="1"] mark.find-hit')).toBeNull();
    expect(pages.querySelector('[data-page-number="2"] .is-current')?.textContent).toBe("PDF");

    expect(await find.next()).toEqual({ matches: 2, current: 1 });
    expect(await find.previous()).toEqual({ matches: 2, current: 2 });

    find.clear();
    expect(pages.querySelectorAll("mark.find-hit")).toHaveLength(0);
    expect(pages.textContent).toBe("the PDFanother PDF herenothing on this page");
  });

  it("counts repeated matches on one page and cycles within it", async () => {
    const { pages, source, ensured } = pagedDocument("pdf pdf pdf", "pdf");
    const find = new FindController(pages, source);

    expect(await find.search("pdf")).toEqual({ matches: 4, current: 1 });
    expect(await find.next()).toEqual({ matches: 4, current: 2 });
    expect(await find.next()).toEqual({ matches: 4, current: 3 });
    expect(ensured).toEqual([1, 1, 1]);
    expect(pages.querySelectorAll(".is-current")).toHaveLength(1);
    expect(await find.next()).toEqual({ matches: 4, current: 4 });
    expect(ensured).toEqual([1, 1, 1, 2]);
  });

  it("keeps the newest navigation when a search and a next press overlap", async () => {
    const { pages, source } = pagedDocument("alpha one", "alpha two");
    const gates: Array<() => void> = [];
    const slow: FindSource = {
      ...source,
      ensurePage: () => new Promise<void>((resolve) => gates.push(resolve)),
    };
    const find = new FindController(pages, slow);

    const searching = find.search("alpha");
    // The search has asked for page 1 and is waiting for it to render.
    await Promise.resolve();
    await Promise.resolve();
    expect(gates).toHaveLength(1);

    const nexting = find.next();
    expect(gates).toHaveLength(2);
    // Page 2 renders first, so the older search is the one that arrives last.
    gates[1]?.();
    await nexting;
    gates[0]?.();
    await searching;

    expect(pages.querySelector('[data-page-number="2"] .is-current')?.textContent).toBe("alpha");
  });

  it("falls back to the spans that are on screen when no page source is given", async () => {
    const pages = pagesWithSpans("the PDF", "another PDF here");
    const find = new FindController(pages);

    expect(await find.search("pdf")).toEqual({ matches: 2, current: 1 });
    expect(pages.querySelectorAll("mark.find-hit")).toHaveLength(2);
    expect(await find.next()).toEqual({ matches: 2, current: 2 });
    expect(pages.querySelector(".is-current")?.textContent).toBe("PDF");

    find.clear();
    expect(pages.querySelectorAll("mark.find-hit")).toHaveLength(0);
    expect(pages.textContent).toBe("the PDFanother PDF here");
  });

  it("reports no matches when nothing matches", async () => {
    const { pages, source } = pagedDocument("nothing here");
    const find = new FindController(pages, source);
    expect(await find.search("missing")).toEqual({ matches: 0, current: 0 });
    expect(await find.next()).toEqual({ matches: 0, current: 0 });
  });

  it("ignores a slow search that a newer query replaced", async () => {
    const { pages, source } = pagedDocument("alpha", "beta");
    let release = (): void => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const find = new FindController(pages, {
      ...source,
      pageText: async () => {
        calls += 1;
        if (calls === 1) {
          await slow;
        }
        return ["alpha", "beta"];
      },
    });
    const first = find.search("alpha");
    expect(await find.search("beta")).toEqual({ matches: 1, current: 1 });
    release();
    await first;
    expect(pages.querySelector(".is-current")?.textContent).toBe("beta");
  });
});
