// @vitest-environment jsdom
/// <reference types="vite/client" />
import { beforeEach, expect, it, vi } from "vitest";
import html from "./index.html?raw";
import { LibraryNav } from "./libraryNav";

beforeEach(() => {
  document.body.innerHTML = html;
});

it("shows one view at a time and reports the choice", () => {
  const onChange = vi.fn();
  const nav = new LibraryNav(document.querySelector<HTMLElement>("#library-panel")!, "library", onChange);

  expect(document.querySelector<HTMLElement>("#library-view")!.hidden).toBe(false);
  document.querySelector<HTMLButtonElement>("#pages-tab")!.click();
  expect(nav.selected).toBe("pages");
  expect(onChange).toHaveBeenCalledWith("pages");
  expect(document.querySelector<HTMLElement>("#pages-view")!.hidden).toBe(false);
  expect(document.querySelector<HTMLElement>("#library-view")!.hidden).toBe(true);
});

it("moves between tabs with the arrow keys", () => {
  const nav = new LibraryNav(document.querySelector<HTMLElement>("#library-panel")!, "library", () => {});
  document.querySelector<HTMLButtonElement>("#library-tab")!.focus();
  document.querySelector<HTMLButtonElement>("#library-tab")!.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
  );
  expect(nav.selected).toBe("pages");
  expect(document.activeElement).toBe(document.querySelector("#pages-tab"));
});
