// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
  PdfViewer,
  RenderCoordinator,
  type PdfViewerState,
  calculateCanvasSize,
  calculateFitScale,
  clampPageNumber,
  clampZoom,
  joinPageTexts,
} from "./pdfLoader";

describe("PDF viewer calculations", () => {
  it("clamps zoom to the supported range", () => {
    expect(clampZoom(0.1)).toBe(0.5);
    expect(clampZoom(1.25)).toBe(1.25);
    expect(clampZoom(8)).toBe(4);
  });

  it("fits a page inside the available content width", () => {
    expect(calculateFitScale(1000, 800, 48)).toBe(1.19);
    expect(calculateFitScale(300, 800, 48)).toBe(0.5);
  });

  it("clamps page numbers to the document", () => {
    expect(clampPageNumber(-2, 10)).toBe(1);
    expect(clampPageNumber(6, 10)).toBe(6);
    expect(clampPageNumber(30, 10)).toBe(10);
  });

  it("uses device pixels for the canvas backing store", () => {
    expect(calculateCanvasSize(612, 792, 2)).toEqual({
      cssWidth: 612,
      cssHeight: 792,
      pixelWidth: 1224,
      pixelHeight: 1584,
    });
  });
});

describe("PdfViewer page tracking", () => {
  it("does not report a page count before a document is loaded", () => {
    const states: PdfViewerState[] = [];
    const container = document.createElement("div");
    const viewer = new PdfViewer(container, document.createElement("div"), {
      onStateChange: (state) => states.push(state),
      onError: () => {},
      requestPassword: async () => null,
    });

    viewer.goToPage(3);

    expect(states).toEqual([{ pageNumber: 1, pageCount: 0, zoom: 1 }]);
  });
});

describe("RenderCoordinator", () => {
  it("cancels previous render tasks and invalidates their generation", () => {
    const coordinator = new RenderCoordinator();
    const cancel = vi.fn();

    const first = coordinator.begin([cancel]);
    const second = coordinator.begin([]);

    expect(cancel).toHaveBeenCalledOnce();
    expect(coordinator.isCurrent(first)).toBe(false);
    expect(coordinator.isCurrent(second)).toBe(true);
  });
});

describe("document text", () => {
  it("labels pages in order and skips empty ones", () => {
    expect(joinPageTexts(["First page", "", "Third page"])).toEqual({
      text: "--- Page 1 ---\nFirst page\n\n--- Page 3 ---\nThird page",
      pages: 3,
      truncated: false,
    });
  });

  it("stops at the character limit and reports truncation", () => {
    const result = joinPageTexts(["a".repeat(40), "b".repeat(40)], 60);
    expect(result.truncated).toBe(true);
    expect(result.text.length).toBeLessThanOrEqual(60);
    expect(result.text).toContain("--- Page 1 ---");
    expect(result.text).not.toContain("--- Page 2 ---");
  });
});
