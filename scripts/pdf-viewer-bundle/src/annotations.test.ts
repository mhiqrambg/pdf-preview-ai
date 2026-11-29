// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { PageViewport } from "pdfjs-dist";
import {
  AnnotationController,
  isAnnotation,
  markupQuads,
  type Annotation,
} from "./annotations";
import { createDocumentStore, type DocumentStore } from "./documentStore";

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// Matches PDF.js for a 600x800 page whose PDF origin is the bottom-left.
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

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function makeStore(): DocumentStore<Annotation> {
  return createDocumentStore<Annotation>(
    "annotations",
    "a".repeat(64),
    isAnnotation,
    memoryStorage(),
  );
}

function pageShell(root: HTMLElement, page: number, rect: Rect): HTMLElement {
  const shell = document.createElement("section");
  shell.className = "pdf-page";
  shell.dataset.pageNumber = String(page);
  // A live page always carries its canvas; the controller uses it to tell a
  // rendered page from a shell that left the render window.
  shell.append(document.createElement("canvas"));
  shell.getBoundingClientRect = () =>
    ({
      ...rect,
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
      toJSON: () => ({}),
    }) as DOMRect;
  root.append(shell);
  return shell;
}

interface Harness {
  root: HTMLElement;
  toolbar: HTMLElement;
  controller: AnnotationController;
  store: DocumentStore<Annotation>;
}

function harness(store = makeStore(), cancelImageCapture = (): void => {}): Harness {
  const root = document.createElement("div");
  const toolbar = document.createElement("div");
  const controller = new AnnotationController(
    root,
    toolbar,
    store,
    () => 1,
    cancelImageCapture,
  );
  return { root, toolbar, controller, store };
}

describe("isAnnotation", () => {
  it("accepts stored markup, notes and ink without screen coordinates", () => {
    expect(
      isAnnotation({
        id: "1",
        page: 2,
        type: "markup",
        kind: "underline",
        quads: [
          [
            { x: 10, y: 20 },
            { x: 30, y: 20 },
            { x: 30, y: 24 },
            { x: 10, y: 24 },
          ],
        ],
      }),
    ).toBe(true);
    expect(isAnnotation({ id: "2", page: 1, type: "note", x: 10, y: 20, text: "Hi" })).toBe(
      true,
    );
    expect(
      isAnnotation({
        id: "3",
        page: 1,
        type: "ink",
        points: [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
      }),
    ).toBe(true);
  });

  it("rejects unknown kinds, missing points and non-finite coordinates", () => {
    expect(
      isAnnotation({
        id: "1",
        page: 1,
        type: "markup",
        kind: "scribble",
        quads: [],
      }),
    ).toBe(false);
    expect(isAnnotation({ id: "1", page: 0, type: "note", x: 1, y: 2, text: "" })).toBe(false);
    expect(isAnnotation({ id: "1", page: 1, type: "ink", points: [{ x: 1, y: 2 }] })).toBe(
      false,
    );
    expect(
      isAnnotation({ id: "1", page: 1, type: "ink", points: [{ x: Number.NaN, y: 2 }, { x: 3, y: 4 }] }),
    ).toBe(false);
  });
});

describe("markupQuads", () => {
  const page = { left: 0, top: 0, right: 600, bottom: 800 };

  it("stores each line rect as a PDF-space quad in corner order", () => {
    expect(
      markupQuads([{ left: 100, right: 400, top: 200, bottom: 214 }], page, fakeViewport(1)),
    ).toEqual([
      [
        { x: 100, y: 600 },
        { x: 400, y: 600 },
        { x: 400, y: 586 },
        { x: 100, y: 586 },
      ],
    ]);
  });

  it("rejects rects outside the page and a rect covering most of the page", () => {
    expect(
      markupQuads([{ left: 700, right: 900, top: 900, bottom: 1000 }], page, fakeViewport(1)),
    ).toEqual([]);
    expect(
      markupQuads([{ left: 0, right: 600, top: 0, bottom: 800 }], page, fakeViewport(1)),
    ).toEqual([]);
  });

  it("clips a rect that crosses the page edge", () => {
    expect(
      markupQuads([{ left: -50, right: 100, top: -10, bottom: 10 }], page, fakeViewport(1)),
    ).toEqual([
      [
        { x: 0, y: 800 },
        { x: 100, y: 800 },
        { x: 100, y: 790 },
        { x: 0, y: 790 },
      ],
    ]);
  });
});

describe("AnnotationController markup", () => {
  it("groups a multiline, multipage selection into one mark per page", () => {
    const { root, controller, store } = harness();
    const first = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    const second = pageShell(root, 2, { left: 0, top: 900, right: 600, bottom: 1700 });
    controller.mountPage(1, first, fakeViewport(1));
    controller.mountPage(2, second, fakeViewport(1));

    const rects: Rect[] = [
      { left: 100, right: 400, top: 200, bottom: 214 },
      { left: 100, right: 400, top: 220, bottom: 234 },
      { left: 100, right: 300, top: 950, bottom: 964 },
    ];
    const range = { getClientRects: () => rects } as unknown as Range;
    controller.addMarkup("highlight", range);

    expect(store.read()).toEqual([
      {
        id: expect.any(String),
        page: 1,
        type: "markup",
        kind: "highlight",
        quads: [
          [
            { x: 100, y: 600 },
            { x: 400, y: 600 },
            { x: 400, y: 586 },
            { x: 100, y: 586 },
          ],
          [
            { x: 100, y: 580 },
            { x: 400, y: 580 },
            { x: 400, y: 566 },
            { x: 100, y: 566 },
          ],
        ],
      },
      {
        id: expect.any(String),
        page: 2,
        type: "markup",
        kind: "highlight",
        quads: [
          [
            { x: 100, y: 750 },
            { x: 300, y: 750 },
            { x: 300, y: 736 },
            { x: 100, y: 736 },
          ],
        ],
      },
    ]);
    expect(first.querySelectorAll("polygon")).toHaveLength(2);
    expect(second.querySelectorAll("polygon")).toHaveLength(1);
  });

  it("redraws stored PDF-space marks at a different scale", () => {
    const { root, controller, store } = harness();
    store.upsert({
      id: "mark",
      page: 1,
      type: "markup",
      kind: "underline",
      quads: [
        [
          { x: 100, y: 600 },
          { x: 400, y: 600 },
          { x: 400, y: 586 },
          { x: 100, y: 586 },
        ],
      ],
    });
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    expect(shell.querySelector("polygon")?.getAttribute("points")).toBe(
      "100,200 400,200 400,214 100,214",
    );

    shell.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1200,
        bottom: 1600,
        width: 1200,
        height: 1600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    controller.mountPage(1, shell, fakeViewport(2));
    expect(shell.querySelectorAll(".annotation-layer")).toHaveLength(1);
    expect(shell.querySelector("polygon")?.getAttribute("points")).toBe(
      "200,400 800,400 800,428 200,428",
    );
  });

  it("does not store a cancelled or too-short ink stroke", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    toolbar.querySelector<HTMLElement>("[data-annotation-mode='ink']")?.click();

    shell.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 200 }),
    );
    document.dispatchEvent(
      new MouseEvent("pointermove", { bubbles: true, clientX: 102, clientY: 201 }),
    );
    document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(store.read()).toEqual([]);

    shell.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 200 }),
    );
    document.dispatchEvent(
      new MouseEvent("pointermove", { bubbles: true, clientX: 150, clientY: 220 }),
    );
    document.dispatchEvent(new MouseEvent("pointercancel", { bubbles: true }));
    expect(store.read()).toEqual([]);
    expect(shell.querySelector(".annotation-ink-draft")).toBeNull();
  });

  it("stores a completed stroke in PDF space", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    toolbar.querySelector<HTMLElement>("[data-annotation-mode='ink']")?.click();

    shell.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 200 }),
    );
    document.dispatchEvent(
      new MouseEvent("pointermove", { bubbles: true, clientX: 150, clientY: 220 }),
    );
    document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));

    expect(store.read()).toEqual([
      {
        id: expect.any(String),
        page: 1,
        type: "ink",
        points: [
          { x: 100, y: 600 },
          { x: 150, y: 580 },
        ],
      },
    ]);
    controller.destroy();
  });

  it("places a page note from the keyboard and saves its text", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));

    toolbar.querySelector<HTMLElement>("[data-annotation-mode='note']")?.click();
    const textarea = document.querySelector<HTMLTextAreaElement>(".annotation-editor-text");
    expect(textarea).not.toBeNull();
    textarea!.value = "Margin note";
    document.querySelector<HTMLButtonElement>(".annotation-editor-actions .primary")?.click();

    expect(store.read()).toEqual([
      {
        id: expect.any(String),
        page: 1,
        type: "note",
        x: 300,
        y: 400,
        text: "Margin note",
      },
    ]);
    expect(document.querySelector(".annotation-editor")).toBeNull();
    controller.destroy();
  });

  it("keeps a failed note draft and reports the failure", () => {
    const failing = {
      read: () => [],
      upsert: () => {
        throw new Error("quota");
      },
      remove: () => {},
    };
    const { root, toolbar, controller } = harness(failing);
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));

    toolbar.querySelector<HTMLElement>("[data-annotation-mode='note']")?.click();
    const textarea = document.querySelector<HTMLTextAreaElement>(".annotation-editor-text");
    textarea!.value = "Keep me";
    document.querySelector<HTMLButtonElement>(".annotation-editor-actions .primary")?.click();

    expect(document.querySelector<HTMLTextAreaElement>(".annotation-editor-text")?.value).toBe(
      "Keep me",
    );
    expect(document.querySelector(".annotation-editor-error")?.textContent).toContain(
      "could not be saved",
    );
    controller.destroy();
  });
});
