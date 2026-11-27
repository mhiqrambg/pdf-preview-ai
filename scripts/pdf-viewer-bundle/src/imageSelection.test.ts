import { describe, expect, it } from "vitest";
import { normalizeRegion } from "./imageSelection";

describe("normalizeRegion", () => {
  const page = { width: 600, height: 800 };

  it("orders the drag corners and returns a page-relative region", () => {
    expect(normalizeRegion(500, 700, 100, 200, page)).toEqual({
      x: 100,
      y: 200,
      width: 400,
      height: 500,
    });
  });

  it("clamps the region to the page", () => {
    expect(normalizeRegion(-20, -10, 900, 900, page)).toEqual({
      x: 0,
      y: 0,
      width: 600,
      height: 800,
    });
  });

  it("rejects a click or a tiny drag", () => {
    expect(normalizeRegion(100, 100, 100, 100, page)).toBeNull();
    expect(normalizeRegion(100, 100, 105, 130, page)).toBeNull();
  });
});
