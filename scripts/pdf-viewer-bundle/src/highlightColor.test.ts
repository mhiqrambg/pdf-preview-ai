// @vitest-environment jsdom

import { expect, it, vi } from "vitest";
import type { PageViewport } from "pdfjs-dist";
import { AnnotationController, HIGHLIGHT_HEX, isAnnotation } from "./annotations";
import { createDocumentStore, type DocumentStore } from "./documentStore";
import type { Annotation } from "./annotations";

function fakeViewport(scale: number): PageViewport {
  return {
    scale,
    width: 600 * scale,
    height: 800 * scale,
    convertToViewportPoint(x: number, y: number) {
      return [x * scale, (800 - y) * scale];
    },
    convertToPdfPoint(x: number, y: number) {
      return [x / scale, 800 - y / scale];
    },
  } as unknown as PageViewport;
}

function harness() {
  const root = document.createElement("div");
  root.innerHTML = '<section class="pdf-page" data-page-number="1"><canvas></canvas></section>';
  const shell = root.querySelector<HTMLElement>(".pdf-page")!;
  shell.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 600, bottom: 800, width: 600, height: 800 }) as DOMRect;
  const toolbar = document.createElement("div");
  const items = new Map<string, string>();
  const store = createDocumentStore<Annotation>("annotations", "a".repeat(64), isAnnotation, {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  });
  const controller = new AnnotationController(root, toolbar, store, () => 1, () => {});
  return { root, shell, controller, store };
}

const range = (left: number, right: number, top: number, bottom: number) => ({
  getClientRects: () => [{ left, right, top, bottom }],
}) as unknown as Range;

it("stores the chosen highlight color and paints the mark with it", () => {
  const { root, shell, controller, store } = harness();
  controller.mountPage(1, shell, fakeViewport(1));
  controller.addMarkup("highlight", range(100, 300, 200, 214), "A line", "green");

  const saved = store.read()[0];
  expect(saved).toMatchObject({ type: "markup", kind: "highlight", color: "green" });
  expect(isAnnotation(saved)).toBe(true);
  expect(shell.querySelector<SVGGElement>(".annotation-highlight")?.style.getPropertyValue("--mark-color"))
    .toBe(HIGHLIGHT_HEX.green);
  controller.destroy();
  root.remove();
});

it("keeps the default yellow implicit and ignores colors on underlines", () => {
  const { shell, controller, store } = harness();
  controller.mountPage(1, shell, fakeViewport(1));
  controller.addMarkup("highlight", range(100, 300, 200, 214), "", "yellow");
  controller.addMarkup("underline", range(100, 300, 300, 314), "", "green");

  const [highlight, underline] = store.read();
  expect(highlight).not.toHaveProperty("color");
  expect(underline).not.toHaveProperty("color");
  controller.destroy();
});

it("rejects an unknown color instead of restoring a broken mark", () => {
  const base = {
    id: "one",
    page: 1,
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
  };
  expect(isAnnotation(base)).toBe(true);
  expect(isAnnotation({ ...base, color: "purple" })).toBe(false);
});
