import { describe, expect, it } from "vitest";
import { placePopover, selectedQuote } from "./selectionPopover";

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
