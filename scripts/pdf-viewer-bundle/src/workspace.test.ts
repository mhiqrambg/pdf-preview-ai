// @vitest-environment jsdom
/// <reference types="vite/client" />
import { beforeEach, expect, it, vi } from "vitest";
import html from "./index.html?raw";
import { Inspector } from "./inspector";
import { ThumbnailPanel } from "./thumbnails";

beforeEach(() => {
  document.body.innerHTML = html;
});

function thumbnails(draw = vi.fn(), go = vi.fn()) {
  const panel = new ThumbnailPanel(document.querySelector<HTMLElement>("#pages-panel")!, {
    drawThumbnail: async (page, canvas, width) => {
      draw(page, canvas, width);
    },
    goToPage: go,
  });
  return { panel, draw, go };
}

it("lists one thumbnail per page and marks the page in view", () => {
  const { panel, draw, go } = thumbnails();
  panel.setDocument(3);

  const items = document.querySelectorAll<HTMLElement>(".thumbnail");
  expect(items).toHaveLength(3);
  expect(draw).toHaveBeenCalledTimes(3);
  expect(document.querySelector<HTMLElement>("#thumbnail-empty")?.hidden).toBe(true);

  panel.setCurrent(2);
  expect(items[1]?.getAttribute("aria-current")).toBe("true");
  expect(items[0]?.getAttribute("aria-current")).toBe("false");

  items[2]?.click();
  expect(go).toHaveBeenCalledWith(3);
});

it("clears the list when the document goes away", () => {
  const { panel } = thumbnails();
  panel.setDocument(2);
  panel.setDocument(0);
  expect(document.querySelectorAll(".thumbnail")).toHaveLength(0);
  expect(document.querySelector<HTMLElement>("#thumbnail-empty")?.hidden).toBe(false);
});

it("keeps the close button beside the assistant tabs, not inside them", () => {
  const nav = document.querySelector("#sidebar-tabs")?.parentElement;
  expect(nav?.querySelectorAll(":scope > .sidebar-tabs > button")).toHaveLength(4);
  expect(nav?.querySelector(":scope > #close-sidebar")).not.toBeNull();
  expect(document.querySelector("#sidebar-tabs #close-sidebar")).toBeNull();
});

it("gives the page list one plain header with its page count", () => {
  const nav = document.querySelector("#pages-panel > .sidebar-nav");
  expect(nav?.querySelector(".panel-title")?.textContent).toBe("Pages");
  expect(nav?.querySelector("#thumbnail-count")).not.toBeNull();
  expect(document.querySelector("#library-tabs")).toBeNull();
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

it("marks the highlight color in the extract list", () => {
  const inspector = new Inspector(document.querySelector<HTMLElement>("#ai-sidebar")!, () => {});
  inspector.renderExtracts([
    {
      id: "m1",
      page: 1,
      type: "markup",
      kind: "highlight",
      color: "green",
      quads: [],
      quote: "Green one",
    },
    {
      id: "m2",
      page: 2,
      type: "markup",
      kind: "underline",
      quads: [],
      quote: "Plain one",
    },
  ]);
  const dots = document.querySelectorAll<HTMLElement>(".extract-color");
  expect(dots).toHaveLength(1);
  expect(dots[0]?.style.getPropertyValue("--swatch")).toBe("#7bc96f");
});

it("renames an extract from its title field", () => {
  const onTitle = vi.fn();
  const inspector = new Inspector(
    document.querySelector<HTMLElement>("#ai-sidebar")!,
    () => {},
    onTitle,
  );
  inspector.renderExtracts([
    {
      id: "m1",
      page: 3,
      type: "markup",
      kind: "highlight",
      quads: [],
      quote: "Attention is all you need",
    },
  ]);
  const input = document.querySelector<HTMLInputElement>(".extract-title")!;
  expect(input.value).toBe("");
  input.value = "Transformers";
  input.dispatchEvent(new Event("change"));
  expect(onTitle).toHaveBeenCalledWith("m1", "Transformers");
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
