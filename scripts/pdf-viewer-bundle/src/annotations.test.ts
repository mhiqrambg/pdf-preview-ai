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

// Matches PageViewport for a 600x800 page rotated 90 degrees: the viewport is
// 800x600 and PDF (x, y) maps to viewport (y, x).
function rotatedViewport(scale: number): PageViewport {
  return {
    scale,
    width: 800 * scale,
    height: 600 * scale,
    convertToViewportPoint(x: number, y: number) {
      return [y * scale, x * scale];
    },
    convertToPdfPoint(x: number, y: number) {
      return [y / scale, x / scale];
    },
  } as unknown as PageViewport;
}

function pointerEvent(
  type: string,
  init: { pointerId?: number; buttons?: number; clientX?: number; clientY?: number } = {},
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: init.buttons ?? 1,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  });
  Object.defineProperty(event, "pointerId", { value: init.pointerId ?? 1 });
  return event;
}

function clickToolbar(toolbar: HTMLElement, mode: string): void {
  toolbar
    .querySelector<HTMLElement>(`[data-annotation-mode='${mode}']`)
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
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

it("shows the annotation tools as icons with names in tooltips", () => {
  const { toolbar, controller } = harness();
  const buttons = [...toolbar.querySelectorAll<HTMLButtonElement>("button[data-annotation-mode]")];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "Sticky note",
    "Draw",
    "Remove",
  ]);
  for (const button of buttons) {
    expect(button.textContent).toBe("");
    expect(button.title).toBe(button.getAttribute("aria-label"));
  }
  controller.destroy();
});

it("turns off AI image capture before arming the annotation eraser", () => {
  let capturing = true;
  const { root, toolbar, controller } = harness(makeStore(), () => { capturing = false; });
  toolbar.querySelector<HTMLButtonElement>('[data-annotation-mode="erase"]')!.click();
  expect(root.dataset.annotationMode).toBe("erase");
  expect(capturing).toBe(false);
  controller.destroy();
});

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
  it("stores the selected text with the mark so extracts can show it", () => {
    const { root, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    const rects: Rect[] = [{ left: 100, right: 300, top: 200, bottom: 214 }];
    controller.addMarkup(
      "underline",
      { getClientRects: () => rects } as unknown as Range,
      "  A quoted sentence  ",
    );
    expect(store.read()[0]).toMatchObject({ quote: "A quoted sentence" });
    expect(isAnnotation(store.read()[0])).toBe(true);
    controller.destroy();
  });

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

    shell.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 200 }));
    document.dispatchEvent(pointerEvent("pointermove", { clientX: 102, clientY: 201 }));
    document.dispatchEvent(pointerEvent("pointerup", { clientX: 102, clientY: 201, buttons: 0 }));
    expect(store.read()).toEqual([]);

    shell.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 200 }));
    document.dispatchEvent(pointerEvent("pointermove", { clientX: 150, clientY: 220 }));
    document.dispatchEvent(pointerEvent("pointercancel", { clientX: 150, clientY: 220, buttons: 0 }));
    expect(store.read()).toEqual([]);
    expect(shell.querySelector(".annotation-ink-draft")).toBeNull();
  });

  it("stores a completed stroke in PDF space", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    toolbar.querySelector<HTMLElement>("[data-annotation-mode='ink']")?.click();

    shell.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 200 }));
    document.dispatchEvent(pointerEvent("pointermove", { clientX: 150, clientY: 220 }));
    document.dispatchEvent(pointerEvent("pointerup", { clientX: 150, clientY: 220, buttons: 0 }));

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

  it("discards a stroke when the button was released outside the window", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    toolbar.querySelector<HTMLElement>("[data-annotation-mode='ink']")?.click();

    shell.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 200 }));
    document.dispatchEvent(pointerEvent("pointermove", { clientX: 150, clientY: 220 }));
    // The pointerup happened outside the window and never reached the page.
    document.dispatchEvent(pointerEvent("pointermove", { clientX: 200, clientY: 260, buttons: 0 }));
    expect(shell.querySelector(".annotation-ink-draft")).toBeNull();

    // Hovering back in and releasing must not commit a stale stroke.
    document.dispatchEvent(pointerEvent("pointermove", { clientX: 260, clientY: 300, buttons: 0 }));
    document.dispatchEvent(pointerEvent("pointerup", { clientX: 260, clientY: 300, buttons: 0 }));
    expect(store.read()).toEqual([]);
    controller.destroy();
  });

  it("ignores pointer events from another pointer", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    toolbar.querySelector<HTMLElement>("[data-annotation-mode='ink']")?.click();

    shell.dispatchEvent(pointerEvent("pointerdown", { pointerId: 1, clientX: 100, clientY: 200 }));
    document.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 2, clientX: 150, clientY: 220 }),
    );
    document.dispatchEvent(
      pointerEvent("pointerup", { pointerId: 2, clientX: 150, clientY: 220, buttons: 0 }),
    );
    expect(store.read()).toEqual([]);
    expect(shell.querySelector(".annotation-ink-draft")).not.toBeNull();

    document.dispatchEvent(
      pointerEvent("pointermove", { pointerId: 1, clientX: 150, clientY: 220 }),
    );
    document.dispatchEvent(
      pointerEvent("pointerup", { pointerId: 1, clientX: 150, clientY: 220, buttons: 0 }),
    );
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
    expect(
      toolbar.querySelector("[data-annotation-mode='note']")?.getAttribute("aria-pressed"),
    ).toBe("false");
    expect(root.dataset.annotationMode).toBeUndefined();
    controller.destroy();
  });

  it("does not place a note or ink on a shell that lost its overlay", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    // A re-render clears the shell and inserts the next canvas before the
    // mount callback, leaving the stored viewport stale.
    shell.replaceChildren(document.createElement("canvas"));
    expect(shell.querySelector(".annotation-layer")).toBeNull();

    clickToolbar(toolbar, "note");
    shell.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 200 }));
    expect(document.querySelector(".annotation-editor")).toBeNull();

    clickToolbar(toolbar, "ink");
    shell.dispatchEvent(pointerEvent("pointerdown", { clientX: 100, clientY: 200 }));
    document.dispatchEvent(pointerEvent("pointermove", { clientX: 150, clientY: 220 }));
    document.dispatchEvent(pointerEvent("pointerup", { clientX: 150, clientY: 220, buttons: 0 }));
    expect(store.read()).toEqual([]);
    expect(shell.querySelector(".annotation-layer")).toBeNull();

    // The keyboard fallback also needs a live layer.
    toolbar.querySelector<HTMLElement>("[data-annotation-mode='note']")?.click();
    expect(document.querySelector(".annotation-editor")).toBeNull();
    controller.destroy();
  });

  it("keeps an earlier save failure visible when a later page succeeds", () => {
    const saved: Annotation[] = [];
    const partial = {
      read: () => saved,
      upsert: (item: Annotation) => {
        if (item.page === 1) {
          throw new Error("quota");
        }
        saved.push(item);
      },
      remove: () => {},
    };
    const { root, toolbar, controller } = harness(partial);
    const first = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    const second = pageShell(root, 2, { left: 0, top: 900, right: 600, bottom: 1700 });
    controller.mountPage(1, first, fakeViewport(1));
    controller.mountPage(2, second, fakeViewport(1));

    const rects = [
      { left: 100, right: 300, top: 200, bottom: 214 },
      { left: 100, right: 300, top: 950, bottom: 964 },
    ];
    controller.addMarkup("highlight", { getClientRects: () => rects } as unknown as Range);

    expect(saved).toHaveLength(1);
    expect(saved[0]?.page).toBe(2);
    const status = toolbar.querySelector<HTMLElement>(".annotation-status");
    expect(status?.hidden).toBe(false);
    expect(status?.textContent).toContain("could not be saved");
    controller.destroy();
  });

  it("keeps a 90-degree viewport quad oriented when drawing and redrawing", () => {
    const page = { left: 0, top: 0, right: 800, bottom: 600 };
    const quads = markupQuads(
      [{ left: 50, right: 150, top: 20, bottom: 60 }],
      page,
      rotatedViewport(1),
    );
    expect(quads).toEqual([
      [
        { x: 20, y: 50 },
        { x: 20, y: 150 },
        { x: 60, y: 150 },
        { x: 60, y: 50 },
      ],
    ]);

    const { root, controller, store } = harness();
    store.upsert({ id: "rotated", page: 1, type: "markup", kind: "underline", quads });
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 800, bottom: 600 });
    controller.mountPage(1, shell, rotatedViewport(1));
    expect(shell.querySelector("polygon")?.getAttribute("points")).toBe(
      "50,20 150,20 150,60 50,60",
    );

    shell.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 1600,
        bottom: 1200,
        width: 1600,
        height: 1200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    controller.mountPage(1, shell, rotatedViewport(2));
    expect(shell.querySelector("polygon")?.getAttribute("points")).toBe(
      "100,40 300,40 300,120 100,120",
    );
    controller.destroy();
  });

  it("keeps a dirty note draft when Escape is pressed", () => {
    const { root, toolbar, controller, store } = harness();
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    toolbar.querySelector<HTMLElement>("[data-annotation-mode='note']")?.click();

    const textarea = document.querySelector<HTMLTextAreaElement>(".annotation-editor-text");
    textarea!.value = "Draft";

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector<HTMLTextAreaElement>(".annotation-editor-text")?.value).toBe(
      "Draft",
    );

    const cancel = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".annotation-editor-actions button"),
    ).find((button) => button.textContent === "Cancel");
    cancel?.click();
    expect(document.querySelector(".annotation-editor")).toBeNull();
    expect(store.read()).toEqual([]);
    controller.destroy();
  });

  it("does not discard a dirty draft when another marker is opened", () => {
    const store = makeStore();
    store.upsert({ id: "one", page: 1, type: "note", x: 100, y: 200, text: "First" });
    store.upsert({ id: "two", page: 1, type: "note", x: 300, y: 400, text: "Second" });
    const { root, controller } = harness(store);
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));

    const markers = shell.querySelectorAll<HTMLButtonElement>(".annotation-note");
    expect(markers).toHaveLength(2);
    markers[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const textarea = document.querySelector<HTMLTextAreaElement>(".annotation-editor-text");
    expect(textarea?.value).toBe("First");
    textarea!.value = "Unsaved edit";

    markers[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.querySelectorAll(".annotation-editor")).toHaveLength(1);
    expect(document.querySelector<HTMLTextAreaElement>(".annotation-editor-text")?.value).toBe(
      "Unsaved edit",
    );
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

  it("guards note deletion behind a confirm step", () => {
    const store = makeStore();
    store.upsert({ id: "one", page: 1, type: "note", x: 100, y: 200, text: "First" });
    const { root, controller } = harness(store);
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));

    shell.querySelector<HTMLButtonElement>(".annotation-note")?.click();
    const remove = document.querySelector<HTMLButtonElement>(
      ".annotation-editor-actions .danger-ghost",
    );
    expect(remove).not.toBeNull();
    remove?.click();

    // First click only arms the destructive action.
    expect(document.querySelector(".annotation-editor")).not.toBeNull();
    expect(store.read()).toHaveLength(1);
    expect(remove?.classList.contains("armed")).toBe(true);

    remove?.click();
    expect(document.querySelector(".annotation-editor")).toBeNull();
    expect(store.read()).toEqual([]);
    controller.destroy();
  });

  it("closes a clean note draft from the header close button", () => {
    const store = makeStore();
    store.upsert({ id: "one", page: 1, type: "note", x: 100, y: 200, text: "First" });
    const { root, controller } = harness(store);
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));

    shell.querySelector<HTMLButtonElement>(".annotation-note")?.click();
    expect(document.querySelector(".annotation-editor")).not.toBeNull();
    document.querySelector<HTMLButtonElement>(".annotation-editor-close")?.click();

    expect(document.querySelector(".annotation-editor")).toBeNull();
    expect(store.read()).toHaveLength(1);
    controller.destroy();
  });

  it("drops the erase badge even when its page re-rendered mid-click", () => {
    const store = makeStore();
    store.upsert({ id: "one", page: 1, type: "note", x: 100, y: 200, text: "First" });
    const { root, toolbar, controller } = harness(store);
    const shell = pageShell(root, 1, { left: 0, top: 0, right: 600, bottom: 800 });
    controller.mountPage(1, shell, fakeViewport(1));
    clickToolbar(toolbar, "erase");
    const badge = shell.querySelector<HTMLButtonElement>(".annotation-delete");
    expect(badge).not.toBeNull();

    // A re-render detaches the overlay layer while its badges are still on
    // screen, so the page entry is stale when the click's refresh runs.
    shell.querySelector(".annotation-layer")?.remove();

    badge?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(store.read()).toEqual([]);
    expect(shell.querySelector(".annotation-delete")).toBeNull();
    controller.destroy();
  });
});
