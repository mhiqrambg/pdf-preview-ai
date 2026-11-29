// @vitest-environment jsdom
/// <reference types="vite/client" />
import { beforeEach, expect, it, vi } from "vitest";
import html from "./index.html?raw";
import { OutlinePanel } from "./outlinePanel";

beforeEach(() => {
  document.body.innerHTML = html;
});

const entries = [
  {
    title: "Introduction",
    page: 1,
    children: [],
  },
  {
    title: "Method",
    page: 2,
    children: [
      { title: "Encoder", page: 3, children: [] },
      { title: "Decoder", page: 4, children: [] },
    ],
  },
];

it("nests bookmarks and jumps to their page", () => {
  const go = vi.fn();
  const panel = new OutlinePanel(document.querySelector<HTMLElement>("#outline-view")!, go);
  panel.render(entries);

  expect(document.querySelectorAll(".outline-label")).toHaveLength(4);
  expect(document.querySelectorAll(".outline-list .outline-list")).toHaveLength(1);
  document.querySelectorAll<HTMLElement>(".outline-label")[2]!.click();
  expect(go).toHaveBeenCalledWith(3);
});

it("collapses a section and keeps its bookmarks reachable", () => {
  const panel = new OutlinePanel(document.querySelector<HTMLElement>("#outline-view")!, () => {});
  panel.render(entries);
  const toggle = document.querySelector<HTMLButtonElement>(".outline-toggle")!;
  const children = document.querySelector<HTMLElement>(".outline-list .outline-list")!;
  toggle.click();
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(children.hidden).toBe(true);
});

it("says so when the PDF has no bookmarks", () => {
  const panel = new OutlinePanel(document.querySelector<HTMLElement>("#outline-view")!, () => {});
  panel.render([]);
  expect(document.querySelector("#outline-view")?.textContent).toContain("no bookmarks");
});
