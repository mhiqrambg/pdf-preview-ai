// @vitest-environment jsdom
/// <reference types="vite/client" />
import { beforeEach, expect, it, vi } from "vitest";
import html from "./index.html?raw";
import { Inspector } from "./inspector";
import { LibraryPanel } from "./libraryPanel";

beforeEach(() => {
  document.body.innerHTML = html;
});

function library(onActivate = (): void => {}): LibraryPanel {
  return new LibraryPanel(document.querySelector<HTMLElement>("#library-panel")!, onActivate);
}

it("lists open documents, filters them by search and marks the current one", () => {
  const panel = library();
  panel.setDocuments([
    { id: "a", name: "Attention Is All You Need.pdf", current: true },
    { id: "b", name: "Scaling Laws.pdf", current: false },
  ]);
  const items = document.querySelectorAll<HTMLElement>(".library-item");
  expect(items).toHaveLength(2);
  expect(items[0]?.getAttribute("aria-current")).toBe("true");
  expect(document.querySelector("#library-count")?.textContent).toContain("2");

  const search = document.querySelector<HTMLInputElement>("#library-search")!;
  search.value = "scaling";
  search.dispatchEvent(new Event("input"));
  expect(document.querySelectorAll(".library-item")).toHaveLength(1);
  expect(document.querySelector("#library-count")?.textContent).toContain("1");
});

it("activates the document that was clicked", () => {
  const activate = vi.fn();
  const panel = library(activate);
  panel.setDocuments([{ id: "doc-1", name: "One.pdf", current: false }]);
  document.querySelector<HTMLElement>(".library-item")!.click();
  expect(activate).toHaveBeenCalledWith("doc-1");
});

it("shows the current document first when sorted by recency", () => {
  const panel = library();
  panel.setDocuments([
    { id: "a", name: "Alpha.pdf", current: false },
    { id: "b", name: "Beta.pdf", current: true },
  ]);
  const sort = document.querySelector<HTMLSelectElement>("#library-sort")!;
  sort.value = "recent";
  sort.dispatchEvent(new Event("change"));
  const items = document.querySelectorAll<HTMLElement>(".library-item");
  expect(items[0]?.dataset.documentId).toBe("b");
});

it("lists marked-up text as extracts with a page jump", () => {
  const go = vi.fn();
  const inspector = new Inspector(document.querySelector<HTMLElement>("#ai-sidebar")!, go);
  inspector.renderExtracts([
    {
      id: "m1",
      page: 3,
      type: "markup",
      kind: "highlight",
      quads: [
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
      ],
      quote: "Attention is all you need",
    },
    { id: "n1", page: 1, type: "note", x: 10, y: 20, text: "Marker only" },
  ]);
  const extracts = document.querySelectorAll(".extract-item");
  expect(extracts).toHaveLength(1);
  expect(document.querySelector(".extract-quote")?.textContent).toBe(
    "Attention is all you need",
  );
  document.querySelector<HTMLElement>(".extract-page")!.click();
  expect(go).toHaveBeenCalledWith(3);
});

it("says how to collect an extract when there are none", () => {
  const inspector = new Inspector(document.querySelector<HTMLElement>("#ai-sidebar")!, () => {});
  inspector.renderExtracts([]);
  expect(document.querySelector("#extracts-panel")?.textContent).toContain("Highlight text");
});

it("renders provenance without exposing the whole file digest", () => {
  const inspector = new Inspector(document.querySelector<HTMLElement>("#ai-sidebar")!, () => {});
  inspector.renderProvenance({ name: "Paper.pdf", pageCount: 12, digest: "abcdef1234567890" });
  const text = document.querySelector("#info-panel")?.textContent ?? "";
  expect(text).toContain("Paper.pdf");
  expect(text).toContain("12 pages");
  expect(text).toContain("abcdef123456…");
  expect(text).not.toContain("abcdef1234567890");
});
