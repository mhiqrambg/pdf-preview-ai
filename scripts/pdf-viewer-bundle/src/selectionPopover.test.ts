// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { placePopover, selectedQuote, SelectionPopover } from "./selectionPopover";

const viewport = { width: 800, height: 600 };
const popover = { width: 360, height: 52 };

describe("placePopover", () => {
  it("places the toolbar above the selected range", () => {
    expect(
      placePopover(
        { left: 300, right: 500, top: 240, bottom: 270 },
        popover,
        viewport,
      ),
    ).toEqual({ x: 220, y: 178 });
  });

  it("falls back below a selection near the top", () => {
    expect(
      placePopover(
        { left: 300, right: 500, top: 20, bottom: 45 },
        popover,
        viewport,
      ),
    ).toEqual({ x: 220, y: 55 });
  });

  it("clamps the toolbar inside both horizontal edges", () => {
    expect(
      placePopover(
        { left: 0, right: 40, top: 240, bottom: 270 },
        popover,
        viewport,
      ).x,
    ).toBe(8);
    expect(
      placePopover(
        { left: 770, right: 800, top: 240, bottom: 270 },
        popover,
        viewport,
      ).x,
    ).toBe(432);
  });
});

describe("selectedQuote", () => {
  it("rejects a whitespace-only selection", () => {
    expect(selectedQuote(" \n\t ")).toBeNull();
  });

  it("keeps the exact selected text", () => {
    expect(selectedQuote("  First line\nsecond line  ")).toBe("  First line\nsecond line  ");
  });
});

describe("SelectionPopover highlight colors", () => {
  it("passes the picked color with the highlight", () => {
    const root = document.createElement("div");
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    const span = document.createElement("span");
    span.textContent = "Hello";
    textLayer.append(span);
    root.append(textLayer);

    const popoverElement = document.createElement("aside");
    const input = document.createElement("input");
    input.setAttribute("data-custom-question", "");
    const swatch = document.createElement("button");
    swatch.setAttribute("data-highlight-color", "green");
    popoverElement.append(input, swatch);

    const cloned = { marker: "clone" } as unknown as Range;
    const liveRange = {
      getBoundingClientRect: () => ({
        left: 100,
        top: 100,
        right: 300,
        bottom: 120,
        width: 200,
        height: 20,
      }),
      cloneRange: () => cloned,
    } as unknown as Range;
    const selection = {
      rangeCount: 1,
      toString: () => "Hello",
      anchorNode: span.firstChild,
      focusNode: span.firstChild,
      getRangeAt: () => liveRange,
      removeAllRanges: () => {},
    };
    vi.spyOn(window, "getSelection").mockReturnValue(selection as unknown as Selection);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 0;
    });

    const onMarkup = vi.fn();
    const popover = new SelectionPopover(root, popoverElement, () => {}, undefined, onMarkup);
    popover.start();
    root.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

    swatch.click();
    expect(onMarkup).toHaveBeenCalledWith("highlight", cloned, "Hello", "green");
    popover.destroy();
    vi.restoreAllMocks();
  });
});

describe("SelectionPopover markup actions", () => {
  it("forwards a snapshot of the selected range to the markup callback", () => {
    const root = document.createElement("div");
    const textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    const span = document.createElement("span");
    span.textContent = "Hello";
    textLayer.append(span);
    root.append(textLayer);

    const popoverElement = document.createElement("aside");
    const input = document.createElement("input");
    input.setAttribute("data-custom-question", "");
    const button = document.createElement("button");
    button.setAttribute("data-markup-action", "garbage");
    popoverElement.append(input, button);

    const cloned = { marker: "clone" } as unknown as Range;
    const liveRange = {
      getBoundingClientRect: () => ({
        left: 100,
        top: 100,
        right: 300,
        bottom: 120,
        width: 200,
        height: 20,
      }),
      cloneRange: () => cloned,
    } as unknown as Range;
    const selection = {
      rangeCount: 1,
      toString: () => "Hello",
      anchorNode: span.firstChild,
      focusNode: span.firstChild,
      getRangeAt: () => liveRange,
      removeAllRanges: () => {},
    };
    vi.spyOn(window, "getSelection").mockReturnValue(selection as unknown as Selection);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 0;
    });

    const onMarkup = vi.fn();
    const popover = new SelectionPopover(root, popoverElement, () => {}, undefined, onMarkup);
    popover.start();
    root.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

    button.click();
    expect(onMarkup).not.toHaveBeenCalled();
    button.setAttribute("data-markup-action", "underline");
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(onMarkup).toHaveBeenCalledWith("underline", cloned, "Hello");
    popover.destroy();
    vi.restoreAllMocks();
  });

  it("ignores markup buttons when the controller supplies no callback", () => {
    const root = document.createElement("div");
    const popoverElement = document.createElement("aside");
    const input = document.createElement("input");
    input.setAttribute("data-custom-question", "");
    const button = document.createElement("button");
    button.setAttribute("data-markup-action", "highlight");
    popoverElement.append(input, button);
    const popover = new SelectionPopover(root, popoverElement, () => {});
    popover.start();

    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(popoverElement.hidden).toBe(true);
    popover.destroy();
  });
});
