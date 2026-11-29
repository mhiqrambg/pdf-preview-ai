// @vitest-environment jsdom
/// <reference types="vite/client" />
import { beforeEach, expect, it, vi } from "vitest";
import html from "./index.html?raw";
import { LibraryPanel } from "./libraryPanel";
import type { LibraryData } from "./libraryStore";

beforeEach(() => {
  document.body.innerHTML = html;
});

function setup(data: Partial<LibraryData> = {}) {
  const activate = vi.fn();
  const onData = vi.fn();
  const onSource = vi.fn();
  const panel = new LibraryPanel(document.querySelector<HTMLElement>("#library-panel")!, {
    activate,
    onData,
    onSource,
  });
  panel.setData({
    entries: [
      {
        digest: "a".repeat(64),
        name: "Paper.pdf",
        title: "",
        pages: 10,
        progress: 4,
        lastOpened: 1,
        favorite: false,
        collection: "",
      },
      {
        digest: "b".repeat(64),
        name: "Book.pdf",
        title: "Reading copy",
        pages: 20,
        progress: 20,
        lastOpened: 2,
        favorite: true,
        collection: "",
      },
    ],
    collections: [],
    ...data,
  });
  return { panel, activate, onData, onSource };
}

it("lists folders as sources with counts and the opened documents", () => {
  const { panel, activate } = setup();
  panel.setOpenDocuments([{ id: "x", name: "Other.pdf", current: false }]);

  const sources = [...document.querySelectorAll("#library-sources .library-source-name")]
    .map((node) => node.textContent);
  expect(sources).toEqual(["All Documents", "Recently Opened", "Favorites", "Reading"]);
  expect(document.querySelector(".library-source-count")?.textContent).toBe("2");

  document.querySelector<HTMLElement>("[data-open-document]")!.click();
  expect(activate).toHaveBeenCalledWith("x");
});

it("filters by folder and search, and sorts by name", () => {
  const { panel, onSource } = setup();
  document.querySelector<HTMLElement>('[data-library-source="favorites"]')!.click();
  expect(onSource).toHaveBeenCalledWith("favorites");
  expect(document.querySelectorAll(".library-entry")).toHaveLength(1);

  document.querySelector<HTMLElement>('[data-library-source="all"]')!.click();
  const search = document.querySelector<HTMLInputElement>("#library-search")!;
  search.value = "paper";
  search.dispatchEvent(new Event("input"));
  expect(document.querySelectorAll(".library-entry")).toHaveLength(1);

  search.value = "";
  search.dispatchEvent(new Event("input"));
  const sort = document.querySelector<HTMLSelectElement>("#library-sort")!;
  sort.value = "name";
  sort.dispatchEvent(new Event("change"));
  const titles = [...document.querySelectorAll(".library-entry-title")].map((node) => node.textContent);
  expect(titles).toEqual(["Paper", "Reading copy"]);
});

it("renames a document from its context menu without touching the file", () => {
  const { panel, onData, activate } = setup();
  const row = document.querySelector<HTMLElement>(".library-entry")!;
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 10 }));
  const rename = [...document.querySelectorAll<HTMLElement>(".library-menu-item")]
    .find((item) => item.textContent === "Rename")!;
  rename.click();

  const input = document.querySelector<HTMLInputElement>(".library-rename")!;
  input.value = "My title";
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  expect(onData).toHaveBeenCalled();
  const renamed = (onData.mock.calls[0]![0] as LibraryData).entries
    .find((entry) => entry.digest === "b".repeat(64));
  expect(renamed?.title).toBe("My title");
  expect(activate).not.toHaveBeenCalled();
});

it("creates a collection and files a document into it", () => {
  const { panel, onData } = setup();
  document.querySelector<HTMLElement>("[data-library-new-collection]")!.click();
  const input = document.querySelector<HTMLInputElement>(".library-inline-input")!;
  input.value = "Thesis";
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

  const filed = onData.mock.calls[0]![0] as LibraryData;
  expect(filed.collections[0]?.name).toBe("Thesis");

  document.querySelector<HTMLElement>('[data-library-source="all"]')!.click();
  const row = document.querySelector<HTMLElement>(".library-entry")!;
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
  const moveTo = [...document.querySelectorAll<HTMLElement>(".library-menu-item")]
    .find((item) => item.textContent === "Move to")!;
  moveTo.click();
  const thesis = [...document.querySelectorAll<HTMLElement>(".library-menu-item")]
    .find((item) => item.textContent === "Thesis")!;
  thesis.click();
  const moved = onData.mock.calls[1]![0] as LibraryData;
  expect(moved.entries.find((entry) => entry.digest === "b".repeat(64))?.collection)
    .toBe(filed.collections[0]?.id);
});

it("removes a document from the library list only", () => {
  const { panel, onData } = setup();
  const row = document.querySelector<HTMLElement>(".library-entry")!;
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
  const remove = [...document.querySelectorAll<HTMLElement>(".library-menu-item")]
    .find((item) => item.textContent === "Remove from Library")!;
  remove.click();
  const kept = onData.mock.calls[0]![0] as LibraryData;
  expect(kept.entries.map((entry) => entry.digest)).toEqual(["a".repeat(64)]);
});

it("shows progress against the page count", () => {
  setup();
  const meta = [...document.querySelectorAll(".library-entry-meta")].map((node) => node.textContent);
  expect(meta).toContain("Page 4 of 10");
  expect(meta).toContain("20 pages");
});
