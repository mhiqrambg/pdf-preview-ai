import { describe, expect, it } from "vitest";
import {
  buildContextMessage,
  buildDocumentMessage,
  buildDocumentsMessage,
  buildPageContext,
  buildImageMessage,
  filterModels,
  followUpQuestions,
  friendlyModelName,
  messageAttachments,
  MAX_ATTACHED_DOCUMENT_CHARS,
  promptForSelectionAction,
  sidebarWidth,
  withPageContext,
} from "./sidebar";

describe("selection prompts", () => {
  it("maps quick actions to concrete questions", () => {
    expect(promptForSelectionAction("explain")).toBe(
      "Explain this passage in plain language.",
    );
    expect(promptForSelectionAction("translate-id")).toBe(
      "Translate this passage into Indonesian.",
    );
  });

  it("keeps the quote and question separate in model context", () => {
    expect(buildContextMessage("What does this mean?", "Quoted text")).toBe(
      'Selected text:\n"""Quoted text"""\n\nQuestion: What does this mean?',
    );
    expect(buildContextMessage("General question", null)).toBe("General question");
  });
});

describe("page context", () => {
  it("names the document and the page the reader is on", () => {
    expect(buildPageContext("Paper.pdf", { page: 220, count: 500 })).toBe(
      'Context: the user is reading "Paper.pdf", page 220 of 500.',
    );
    expect(buildPageContext(null, { page: 3, count: 0 })).toBe(
      "Context: the user is reading this PDF.",
    );
  });

  it("prefixes the text question and the image text part", () => {
    expect(withPageContext("Where is the figure?", "Context: page 220.")).toBe(
      "Context: page 220.\n\nWhere is the figure?",
    );
    expect(withPageContext([
      { type: "text", text: "Where is the figure?" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } },
    ], "Context: page 220.")).toEqual([
      { type: "text", text: "Context: page 220.\n\nWhere is the figure?" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } },
    ]);
  });
});

describe("sent message attachments", () => {
  it("captures the active quote, image, or documents for the bubble", () => {
    expect(messageAttachments("Quoted passage", null, [], "Paper.pdf")).toEqual([{
      fileName: "Paper.pdf",
      prefix: "sharing",
      quote: "Quoted passage",
      image: false,
    }]);
    expect(messageAttachments(null, null, [{ id: null, name: "Paper.pdf" }], "Paper.pdf"))
      .toEqual([{
        fileName: "Paper.pdf",
        prefix: "sharing",
        quote: null,
        image: false,
      }]);
    expect(messageAttachments(null, null, [], "Paper.pdf")).toEqual([]);
    expect(messageAttachments(null, null, [
      { id: "a", name: "One.pdf" },
      { id: "b", name: "Two.pdf" },
    ], "Paper.pdf")).toEqual([
      { fileName: "One.pdf", prefix: "sharing", quote: null, image: false },
      { fileName: "Two.pdf", prefix: "sharing", quote: null, image: false },
    ]);
    expect(messageAttachments("Quoted passage", null, [], null)[0]?.fileName).toBeNull();
    expect(messageAttachments(null, {
      dataUrl: "data:image/jpeg;base64,AAAA",
      pageNumber: 2,
    }, [], "Paper.pdf")).toEqual([{
      fileName: "Paper.pdf",
      prefix: "imageFrom",
      quote: null,
      image: true,
      imageUrl: "data:image/jpeg;base64,AAAA",
    }]);
    expect(messageAttachments(null, {
      dataUrl: "data:image/jpeg;base64,BBBB",
      pageNumber: 1,
      name: "Scan.pdf",
      kind: "pdf",
    }, [], "Paper.pdf")[0]).toMatchObject({
      fileName: "Scan.pdf",
      prefix: "pdfExcerpt",
      image: true,
    });
  });
});

describe("documents message", () => {
  it("names every attached document before the question", () => {
    expect(buildDocumentsMessage("Compare them", [
      { name: "A.pdf", text: "A body" },
      { name: "B.pdf", text: "B body" },
    ])).toBe(
      'Document "A.pdf":\n"""A body"""\n\nDocument "B.pdf":\n"""B body"""\n\nQuestion: Compare them',
    );
  });

  it("caps the combined document text", () => {
    const message = buildDocumentsMessage("Q", [{
      name: "Huge.pdf",
      text: "x".repeat(MAX_ATTACHED_DOCUMENT_CHARS + 10),
    }]);
    expect(message).toContain("…");
    expect(message.endsWith("…\n\nQuestion: Q")).toBe(true);
    expect(message.length).toBeLessThan(MAX_ATTACHED_DOCUMENT_CHARS + 40);
  });
});

describe("sidebarWidth", () => {
  it("clamps drag resizing to a usable range", () => {
    expect(sidebarWidth(100, 1200)).toBe(280);
    expect(sidebarWidth(900, 1200)).toBe(660);
    expect(sidebarWidth(420, 1200)).toBe(420);
  });
});

describe("followUpQuestions", () => {
  it("suggests follow-ups about the selected passage when there is a quote", () => {
    expect(followUpQuestions(true)).toEqual([
      "Explain this in more detail",
      "Give a concrete example",
      "What is the key takeaway?",
    ]);
  });

  it("suggests document-level follow-ups without a quote", () => {
    expect(followUpQuestions(false)[0]).toBe("Summarize this document");
  });
});

describe("image attachment", () => {
  it("sends the question and the cropped image as content parts", () => {
    expect(buildImageMessage("What is in this chart?", "data:image/jpeg;base64,abc")).toEqual([
      { type: "text", text: "What is in this chart?" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,abc" } },
    ]);
  });
});

describe("model search", () => {
  const models = ["gpt-5-mini", "gpt-5-nano", "claude-sonnet-4"];

  it("lists every model for an empty query", () => {
    expect(filterModels(models, "  ")).toEqual(models);
  });

  it("matches anywhere in the name, ignoring case", () => {
    expect(filterModels(models, "GPT")).toEqual(["gpt-5-mini", "gpt-5-nano"]);
    expect(filterModels(models, "sonnet")).toEqual(["claude-sonnet-4"]);
    expect(filterModels(models, "llama")).toEqual([]);
  });
});

describe("friendly model names", () => {
  it("shortens vendor ids to two words", () => {
    expect(friendlyModelName("deepseek-v4.1-flash-1017-flex")).toBe("DeepSeek Flash");
    expect(friendlyModelName("gpt-5-mini")).toBe("GPT Mini");
    expect(friendlyModelName("claude-sonnet-4-20250514")).toBe("Claude Sonnet");
    expect(friendlyModelName("gemini-2.5-pro")).toBe("Gemini Pro");
    expect(friendlyModelName("llama-3.1-8b-instruct")).toBe("Llama");
  });

  it("drops the provider prefix and keeps a bare id readable", () => {
    expect(friendlyModelName("openai/gpt-5")).toBe("GPT");
    expect(friendlyModelName("")).toBe("");
  });
});

describe("whole document context", () => {
  it("wraps the document text and keeps the question separate", () => {
    expect(buildDocumentMessage("Summarize this", "--- Page 1 ---\nHello")).toBe(
      'Document text:\n"""--- Page 1 ---\nHello"""\n\nQuestion: Summarize this',
    );
  });
});
