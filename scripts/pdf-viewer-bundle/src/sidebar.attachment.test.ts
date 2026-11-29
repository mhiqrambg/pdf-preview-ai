// @vitest-environment jsdom
/// <reference types="vite/client" />

import { beforeEach, expect, it, vi } from "vitest";
import html from "./index.html?raw";
import { streamChat } from "./aiClient";
import { appendEntry, loadChat } from "./chatHistory";
import { DEFAULT_SETTINGS, saveFetchedModels } from "./settings";
import { SidebarController } from "./sidebar";
import { SidebarPanels } from "./sidebarPanels";

vi.mock("./aiClient", () => ({
  streamChat: vi.fn(async (
    _settings: unknown,
    _messages: unknown,
    _signal: AbortSignal,
    onDelta: (delta: string) => void,
  ) => {
    onDelta("An answer");
  }),
}));

const waitFor = async (condition: () => boolean): Promise<void> => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition was not met");
};

beforeEach(() => {
  document.body.innerHTML = html;
  localStorage.clear();
  vi.mocked(streamChat).mockClear();
});

const settings = { ...DEFAULT_SETTINGS, model: "test-model" };

it("estimates draft and attachment tokens beside the model, with a percentage only for known capacity", async () => {
  const sidebar = new SidebarController(
    () => settings, () => {}, () => {},
    async () => ({ text: "data".repeat(2_000), pages: 1, truncated: false }),
  );
  sidebar.setDocumentName("Paper.pdf");
  const meter = document.querySelector("#context-usage");
  expect(meter?.previousElementSibling?.id).toBe("model-chip");
  const composer = document.querySelector<HTMLTextAreaElement>("#chat-composer")!;
  composer.value = "abcd".repeat(1_000);
  composer.dispatchEvent(new Event("input"));
  expect(meter?.textContent).toMatch(/^~1(?:\.\d)?k token/);
  expect(meter?.textContent).not.toContain("%");
  saveFetchedModels(settings.baseUrl, [settings.model], localStorage, { [settings.model]: 10_000 });
  sidebar.refreshModel();
  expect(meter?.textContent).toContain("/ 10k (10%)");
  saveFetchedModels(settings.baseUrl, [settings.model], localStorage, { [settings.model]: 1_000_000 });
  sidebar.refreshModel();
  expect(meter?.textContent).toContain("/ 1M (0%)");
  saveFetchedModels(settings.baseUrl, [settings.model], localStorage, { [settings.model]: 10_000 });
  sidebar.refreshModel();

  document.querySelector<HTMLButtonElement>("#use-current-pdf")!.click();
  await waitFor(() => meter?.textContent?.includes("/ 10k (30%)") === true);
  sidebar.attachImage({ dataUrl: `data:image/png;base64,${"A".repeat(100_000)}`, pageNumber: 1 });
  expect(meter?.textContent).toContain("/ 10k (40%)");
  sidebar.clearSelection();
  expect(meter?.textContent).toContain("/ 10k (10%)");
});

const send = async (sidebar: SidebarController, question: string): Promise<void> => {
  document.querySelector<HTMLInputElement>("#chat-composer")!.value = question;
  document.querySelector<HTMLButtonElement>("#send-message")!.click();
  await waitFor(() => localStorage.getItem("pdf-preview.chat-history.v1") !== null);
};

it("does not put text marked up locally in a subsequent chat request", async () => {
  const sidebar = new SidebarController(() => settings);
  sidebar.setDocumentName("Paper.pdf");
  sidebar.previewSelection("Text selected only for markup");
  sidebar.discardSelectionPreview("Text selected only for markup");
  await send(sidebar, "What page am I on?");

  const messages = JSON.stringify(vi.mocked(streamChat).mock.calls[0]?.[1]);
  expect(messages).toContain("What page am I on?");
  expect(messages).not.toContain("Text selected only for markup");
});

it("finishes and saves an AI reply while the private Notes tab is showing", async () => {
  const root = document.querySelector<HTMLElement>("#ai-sidebar")!;
  const panels = new SidebarPanels(root);
  const sidebar = new SidebarController(() => settings);
  sidebar.setDocumentName("Paper.pdf");
  panels.setNotesAvailable(true);
  document.querySelector("#notes-panel")!.textContent = "Private notes, not chat context";
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => { resume = resolve; });
  vi.mocked(streamChat).mockImplementationOnce(async (_settings, _messages, _signal, onDelta) => {
    onDelta("First part. ");
    await paused;
    onDelta("Second part.");
  });
  const sent = send(sidebar, "Keep answering while I take notes");
  await waitFor(() => vi.mocked(streamChat).mock.calls.length === 1);
  root.querySelector<HTMLButtonElement>("#notes-tab")!.click();
  expect(root.querySelector<HTMLElement>("#assistant-panel")!.hidden).toBe(true);
  expect(JSON.stringify(vi.mocked(streamChat).mock.calls[0]?.[1])).not.toContain("Private notes");
  resume();
  await sent;
  panels.showAssistant();
  expect(document.querySelector("#chat-messages")?.textContent).toContain("First part. Second part.");
  expect(loadChat("Paper.pdf").at(-1)?.answer).toBe("First part. Second part.");
});

it("sends the selected passage with the bubble as a card above the question", async () => {
  const sidebar = new SidebarController(() => settings);
  sidebar.setDocumentName("Laporan_Aerial_House_Detection_2026.pdf");
  sidebar.previewSelection("Detected buildings occupy 42% of the frame.");
  await send(sidebar, "ini maksudnya apa?");

  const article = document.querySelector<HTMLElement>(".chat-message.user")!;
  const card = article.querySelector<HTMLElement>(".message-attachment")!;
  expect(article.firstElementChild).toBe(card);
  expect(card.querySelector(".message-attachment-name")!.textContent)
    .toBe("Laporan_Aerial_House_Detection_2026.pdf");
  expect(card.querySelector(".message-attachment-prefix")!.textContent).toBe("Sharing");
  expect(card.querySelector("blockquote")!.textContent)
    .toBe("Detected buildings occupy 42% of the frame.");
  expect(card.querySelector("button, .message-attachment-remove")).toBeNull();
  expect(article.querySelector(".message-bubble")!.textContent).toBe("ini maksudnya apa?");
  expect(loadChat("Laporan_Aerial_House_Detection_2026.pdf")[0]?.attachments).toEqual([{
    fileName: "Laporan_Aerial_House_Detection_2026.pdf",
    prefix: "sharing",
    quote: "Detected buildings occupy 42% of the frame.",
    image: false,
  }]);
});

it("shows the cropped image thumbnail and keeps only its label in history", async () => {
  const sidebar = new SidebarController(() => settings);
  sidebar.setDocumentName("Paper.pdf");
  sidebar.attachImage({ dataUrl: "data:image/jpeg;base64,AAAA", pageNumber: 2 });
  expect(document.querySelector<HTMLElement>("#quote-card")!.hidden).toBe(false);
  await send(sidebar, "What is this figure?");

  const article = document.querySelector<HTMLElement>(".chat-message.user")!;
  const card = article.querySelector<HTMLElement>(".message-attachment")!;
  expect(card.querySelector("img")!.getAttribute("src")).toBe("data:image/jpeg;base64,AAAA");
  expect(card.querySelector(".message-attachment-prefix")!.textContent).toBe("Image from");
  expect(card.querySelector(".message-attachment-name")!.textContent).toBe("Paper.pdf");
  expect(article.querySelector(".message-bubble")!.textContent).toBe("What is this figure?");
  const entry = loadChat("Paper.pdf")[0];
  expect(entry?.attachments).toEqual([{
    fileName: "Paper.pdf",
    prefix: "imageFrom",
    quote: null,
    image: true,
  }]);
  expect(JSON.stringify(entry)).not.toContain("data:image");
});

it("attaches the current PDF and more than one other open PDF together", async () => {
  const sidebar = new SidebarController(
    () => settings,
    () => {},
    () => {},
    async () => ({ text: "--- Page 1 ---\nCurrent body", pages: 1, truncated: false }),
    () => ({ page: 220, count: 500 }),
    () => {},
    async (id) => ({
      text: `--- Page 1 ---\nBody of ${id}`,
      pages: 1,
      truncated: false,
    }),
  );
  sidebar.setDocumentName("Current.pdf");
  sidebar.setOpenDocuments([
    { id: "one", name: "One.pdf", current: false },
    { id: "two", name: "Two.pdf", current: false },
    { id: "current", name: "Current.pdf", current: true },
  ]);
  document.querySelector<HTMLButtonElement>("#attach-area")!.click();
  document.querySelector<HTMLButtonElement>("#use-current-pdf")!.click();
  document.querySelector<HTMLButtonElement>('[data-document-id="one"]')!.click();
  document.querySelector<HTMLButtonElement>('[data-document-id="two"]')!.click();
  expect(document.querySelectorAll(".document-attachment")).toHaveLength(3);

  await send(sidebar, "Compare all three?");
  const messages = vi.mocked(streamChat).mock.calls[0]?.[1] as
    | Array<{ content: unknown }>
    | undefined;
  const content = String(messages?.[0]?.content);
  expect(content).toContain('Context: the user is reading "Current.pdf", page 220 of 500.');
  expect(content).toContain('Document "Current.pdf":');
  expect(content).toContain('Document "One.pdf":');
  expect(content).toContain('Document "Two.pdf":');
  expect(content).toContain("Current body");
  expect(content).toContain("Body of one");
  expect(content).toContain("Body of two");

  expect(document.querySelectorAll(".chat-message.user .message-attachment")).toHaveLength(3);
  expect(loadChat("Current.pdf")[0]?.attachments?.map((item) => item.fileName))
    .toEqual(["Current.pdf", "One.pdf", "Two.pdf"]);
});

it.each([true, false])("sends a screen selection and PDF together (image first: %s)", async (imageFirst) => {
  const sidebar = new SidebarController(
    () => settings, () => {}, () => {},
    async () => ({ text: "Text of the PDF", pages: 1, truncated: false }),
  );
  sidebar.setDocumentName("Paper.pdf");
  const url = "data:image/jpeg;base64,AAAA";
  const addImage = () => sidebar.attachImage({ dataUrl: url, pageNumber: 1 });
  const addPdf = () => document.querySelector<HTMLButtonElement>("#use-current-pdf")!.click();
  if (imageFirst) { addImage(); addPdf(); } else { addPdf(); addImage(); }
  expect(document.querySelector<HTMLElement>("#quote-card")!.hidden).toBe(false);
  expect(document.querySelectorAll(".document-attachment")).toHaveLength(1);

  await send(sidebar, "Compare the figure and text");

  const messages = vi.mocked(streamChat).mock.calls[0]?.[1] as Array<{ content: unknown }>;
  expect(messages[0]?.content).toEqual([
    { type: "text", text: expect.stringContaining("Text of the PDF") },
    { type: "image_url", image_url: { url } },
  ]);
  expect(document.querySelectorAll(".chat-message.user .message-attachment")).toHaveLength(2);
  const entry = loadChat("Paper.pdf")[0];
  expect(entry?.attachments?.map((attachment) => attachment.image)).toEqual([false, true]);
  expect(JSON.stringify(entry)).not.toContain("data:image");
});

it("removes the image and PDF independently", () => {
  const sidebar = new SidebarController(() => settings);
  sidebar.setDocumentName("Paper.pdf");
  const addImage = () => sidebar.attachImage({ dataUrl: "data:image/jpeg;base64,AAAA", pageNumber: 1 });
  document.querySelector<HTMLButtonElement>("#use-current-pdf")!.click();
  addImage();
  document.querySelector<HTMLButtonElement>("#clear-quote")!.click();
  expect(document.querySelector<HTMLElement>("#quote-card")!.hidden).toBe(true);
  expect(document.querySelectorAll(".document-attachment")).toHaveLength(1);
  addImage();
  document.querySelector<HTMLButtonElement>(".document-attachment-remove")!.click();
  expect(document.querySelector<HTMLElement>("#quote-card")!.hidden).toBe(false);
  expect(document.querySelectorAll(".document-attachment")).toHaveLength(0);
});

it("restores the saved attachment card when reopening a session", () => {
  appendEntry("Paper.pdf", "a", "What is this?", "An answer", localStorage, 1, [{
    fileName: "Paper.pdf",
    prefix: "sharing",
    quote: "Saved passage",
    image: false,
  }]);
  const sidebar = new SidebarController(() => settings);
  sidebar.setDocumentName("Paper.pdf");
  sidebar.open();

  const article = document.querySelector<HTMLElement>(".chat-message.user")!;
  const card = article.querySelector<HTMLElement>(".message-attachment")!;
  expect(card.querySelector(".message-attachment-name")!.textContent).toBe("Paper.pdf");
  expect(card.querySelector("blockquote")!.textContent).toBe("Saved passage");
  expect(article.querySelector(".message-bubble")!.textContent).toBe("What is this?");
});
