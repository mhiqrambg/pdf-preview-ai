import { streamChat, type ChatMessage } from "./aiClient";
import {
  appendEntry,
  clearSession,
  createSessionId,
  loadChat,
  loadSessions,
  makeEntry,
  sessionTitle,
  truncateChat,
  type AttachmentPrefix,
  type ChatAttachment,
  type ChatEntry,
} from "./chatHistory";
import { renderChatMarkdown } from "./chatRenderer";
import { imageFileDataUrl, pdfPageDataUrl } from "./imageSelection";
import { activeLanguage, t, type StringKey } from "./i18n";
import type { DocumentText } from "./pdfLoader";
import type { SelectionAction, SelectionRequest } from "./selectionPopover";
import { loadFetchedModels, loadModelContextWindow, type AISettings } from "./settings";

export function promptForSelectionAction(action: SelectionAction): string {
  switch (action) {
  case "explain":
    return t("prompt.explain");
  case "summarize":
    return t("prompt.summarize");
  case "translate-id":
    return t("prompt.translateId");
  case "translate-en":
    return t("prompt.translateEn");
  case "custom":
    return "";
  }
}

export function buildContextMessage(question: string, quote: string | null): string {
  return quote === null
    ? question
    : `Selected text:\n"""${quote}"""\n\nQuestion: ${question}`;
}

export interface PageLocation {
  page: number;
  count: number;
}

// The model cannot see the reader's viewport, so every request says which
// document and page they are looking at.
export function buildPageContext(
  name: string | null,
  location: PageLocation,
): string {
  const label = name === null || name.length === 0 ? "this PDF" : `"${name}"`;
  return location.count > 0
    ? `Context: the user is reading ${label}, page ${location.page} of ${location.count}.`
    : `Context: the user is reading ${label}.`;
}

export interface SharedDocument {
  id: string;
  name: string;
  current: boolean;
}

export interface DocumentAttachment {
  id: string | null;
  name: string;
}

export function withPageContext(
  content: ChatMessage["content"],
  context: string,
): ChatMessage["content"] {
  if (typeof content === "string") {
    return `${context}\n\n${content}`;
  }
  const [first, ...rest] = content;
  if (first !== undefined && first.type === "text") {
    return [{ type: "text", text: `${context}\n\n${first.text}` }, ...rest];
  }
  return [{ type: "text", text: context }, ...content];
}

export function sidebarWidth(requested: number, containerWidth: number): number {
  return Math.round(Math.min(containerWidth * 0.55, Math.max(280, requested)));
}

export function buildDocumentMessage(
  question: string,
  documentText: string,
  name: string | null = null,
): string {
  const label = name === null ? "Document text" : `Document text from "${name}"`;
  return `${label}:\n"""${documentText}"""\n\nQuestion: ${question}`;
}

export function buildImageMessage(question: string, imageUrl: string): ChatMessage["content"] {
  return [
    { type: "text", text: question },
    { type: "image_url", image_url: { url: imageUrl } },
  ];
}

export function followUpQuestions(hasQuote: boolean): string[] {
  return hasQuote
    ? [t("followUp.moreDetail"), t("followUp.example"), t("followUp.takeaway")]
    : [t("followUp.summarize"), t("followUp.keyPoints"), t("followUp.conclusion")];
}

const ATTACHMENT_PREFIX: Record<AttachmentPrefix, StringKey> = {
  sharing: "sidebar.sharing",
  imageFrom: "sidebar.imageFrom",
  pdfExcerpt: "sidebar.pdfExcerpt",
};

interface LastSubmission {
  question: string;
  quote: string | null;
  hasImage: boolean;
  attachments: MessageAttachment[];
}

interface PendingReply {
  documentName: string;
  sessionId: string;
  question: string;
  hasContext: boolean;
  controller: AbortController;
  content: string;
  assistant: HTMLElement | null;
  questionElement: HTMLElement | null;
  attachments: MessageAttachment[];
}

interface CompletedTurn {
  element: HTMLElement;
  entry: ChatEntry;
  context: ChatMessage[];
}

export interface ImageAttachment {
  dataUrl: string;
  pageNumber: number;
  name?: string;
  kind?: "pdf" | "image";
}

export interface MessageAttachment extends ChatAttachment {
  imageUrl?: string;
}

export const MAX_ATTACHED_DOCUMENT_CHARS = 60_000;

function estimatedTokens(content: ChatMessage["content"]): number {
  // shortcut: no model-specific tokenizer; estimate text length and a flat image cost.
  const text = (value: string): number => Math.ceil(value.length / 4);
  return 4 + (typeof content === "string" ? text(content)
    : content.reduce((sum, part) => sum + (part.type === "text" ? text(part.text) : 1_024), 0));
}

function compactTokens(tokens: number): string {
  const format = new Intl.NumberFormat(activeLanguage(), { maximumFractionDigits: 1 });
  if (tokens >= 1_000_000) return `${format.format(tokens / 1_000_000)}M`;
  return tokens >= 1_000 ? `${format.format(tokens / 1_000)}k` : format.format(tokens);
}

export function buildDocumentsMessage(
  question: string,
  documents: Array<{ name: string; text: string }>,
): string {
  const body = documents
    .map((document) => `Document "${document.name}":\n"""${document.text}"""`)
    .join("\n\n");
  const clipped = body.length > MAX_ATTACHED_DOCUMENT_CHARS
    ? `${body.slice(0, MAX_ATTACHED_DOCUMENT_CHARS)}\n…`
    : body;
  return `${clipped}\n\nQuestion: ${question}`;
}

export function messageAttachments(
  quote: string | null,
  image: ImageAttachment | null,
  documents: DocumentAttachment[],
  documentName: string | null,
): MessageAttachment[] {
  const attachments: MessageAttachment[] = documents.map((document) => ({
    fileName: document.name,
    prefix: "sharing",
    quote: null,
    image: false,
  }));
  if (image !== null) {
    attachments.push({
      fileName: image.name ?? documentName,
      prefix: image.kind === "pdf" ? "pdfExcerpt" : "imageFrom",
      quote: null,
      image: true,
      imageUrl: image.dataUrl,
    });
  } else if (quote !== null && attachments.length === 0) {
    attachments.push({
      fileName: documentName,
      prefix: "sharing",
      quote,
      image: false,
    });
  }
  return attachments;
}

const VENDOR_NAMES: Record<string, string> = {
  anthropic: "Anthropic",
  claude: "Claude",
  deepseek: "DeepSeek",
  gemini: "Gemini",
  glm: "GLM",
  gpt: "GPT",
  grok: "Grok",
  kimi: "Kimi",
  llama: "Llama",
  meta: "Meta",
  mistral: "Mistral",
  openai: "OpenAI",
  phi: "Phi",
  qwen: "Qwen",
};

const MODEL_NOISE = new Set([
  "chat", "flex", "instruct", "it", "latest", "preview", "thinking", "turbo",
]);

function isVersionToken(token: string): boolean {
  return /^v?\d+(\.\d+)*$/.test(token) || /^\d+(\.\d+)?[bkm]$/.test(token);
}

// The composer shows a short, readable name; the menu keeps the full model id.
export function friendlyModelName(id: string): string {
  const segment = id.trim().split("/").pop() ?? "";
  if (segment.length === 0) {
    return "";
  }
  const tokens = segment.split(/[-_.:]+/).filter((token) => token.length > 0);
  const words: string[] = [];
  let vendor = "";
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (vendor.length === 0) {
      const base = lower.replace(/\d+$/, "");
      vendor = VENDOR_NAMES[lower]
        ?? VENDOR_NAMES[base]
        ?? lower.charAt(0).toUpperCase() + lower.slice(1);
      continue;
    }
    if (isVersionToken(lower) || MODEL_NOISE.has(lower)) {
      continue;
    }
    words.push(lower.charAt(0).toUpperCase() + lower.slice(1));
    if (words.length === 2) {
      break;
    }
  }
  return [vendor, ...words].join(" ").trim();
}

export function filterModels(models: string[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  return needle.length === 0
    ? models
    : models.filter((model) => model.toLowerCase().includes(needle));
}

export class SidebarController {
  private readonly root: HTMLElement;
  private readonly workspace: HTMLElement;
  private readonly viewerScroll: HTMLElement;
  private lastSidebarFocus: HTMLElement | null = null;
  private readonly toggleButton: HTMLButtonElement | null;
  private readonly closeButton: HTMLButtonElement;
  private readonly newChatButton: HTMLButtonElement;
  private readonly historyToggle: HTMLButtonElement;
  private readonly historyView: HTMLElement;
  private readonly historyList: HTMLElement;
  private readonly chatView: HTMLElement;
  private readonly headerSubtitle: HTMLElement;
  private readonly revertDialog: HTMLDialogElement;
  private readonly confirmRevert: HTMLButtonElement;
  private readonly splitter: HTMLElement;
  private readonly quoteCard: HTMLElement;
  private readonly quoteIcon: HTMLElement;
  private readonly quoteImage: HTMLImageElement;
  private readonly quotePrefix: HTMLElement;
  private readonly quoteSource: HTMLElement;
  private readonly quoteText: HTMLElement;
  private readonly clearQuoteButton: HTMLButtonElement;
  private readonly emptyState: HTMLElement;
  private readonly messagesElement: HTMLElement;
  private readonly suggestionsElement: HTMLElement;
  private readonly composer: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly errorElement: HTMLElement;
  private readonly retryButton: HTMLButtonElement;
  private readonly attachButton: HTMLButtonElement;
  private readonly modelChip: HTMLButtonElement;
  private readonly modelChipLabel: HTMLElement;
  private readonly modelMenu: HTMLElement;
  private readonly modelSearch: HTMLInputElement;
  private readonly modelList: HTMLElement;
  private readonly attachFile: HTMLInputElement;
  private readonly attachMenu: HTMLElement;
  private readonly currentPdfOption: HTMLButtonElement;
  private readonly attachPdfName: HTMLElement;
  private readonly selectAreaOption: HTMLButtonElement;
  private readonly uploadOption: HTMLButtonElement;
  private readonly attachDocuments: HTMLElement;
  private readonly documentAttachments: HTMLElement;
  private attachedDocuments: DocumentAttachment[] = [];
  private openDocuments: SharedDocument[] = [];
  private activeQuote: string | null = null;
  private activeImage: ImageAttachment | null = null;
  private documentName: string | null = null;
  private activeSessionId: string | null = null;
  private historyViewOpen = false;
  private pending: PendingReply | null = null;
  private messages: ChatMessage[] = [];
  private lastSubmission: LastSubmission | null = null;
  private completedTurns: CompletedTurn[] = [];
  private selectedMessage: HTMLElement | null = null;
  private revertTarget: {
    name: string;
    sessionId: string;
    index: number;
    entries: ChatEntry[];
    context: ChatMessage[];
    button: HTMLButtonElement;
  } | null = null;

  constructor(
    getSettings: () => AISettings,
    private readonly onModelChange: (model: string) => void = () => {},
    private readonly onSelectArea: () => void = () => {},
    private readonly getDocumentText: () => Promise<DocumentText> = async () => ({
      text: "",
      pages: 0,
      truncated: false,
    }),
    private readonly getPageLocation: () => PageLocation = () => ({ page: 1, count: 0 }),
    private readonly requestDocuments: () => void = () => {},
    private readonly getSharedDocumentText: (id: string) => Promise<DocumentText | null> =
      async () => null,
  ) {
    this.getSettings = getSettings;
    this.root = requiredElement("#ai-sidebar");
    this.workspace = requiredElement("#workspace");
    this.viewerScroll = requiredElement("#viewer-scroll");
    this.toggleButton = document.querySelector<HTMLButtonElement>("#ai-toggle");
    this.closeButton = requiredElement("#close-sidebar");
    this.newChatButton = requiredElement("#new-chat");
    this.historyToggle = requiredElement("#history-toggle");
    this.historyView = requiredElement("#history-view");
    this.historyList = requiredElement("#history-list");
    this.chatView = requiredElement("#chat-view");
    this.headerSubtitle = requiredElement("#sidebar-subtitle");
    this.revertDialog = requiredElement("#revert-message-dialog");
    this.confirmRevert = requiredElement("#confirm-revert-message");
    this.splitter = requiredElement("#sidebar-resizer");
    this.quoteCard = requiredElement("#quote-card");
    this.quoteIcon = requiredElement("#quote-icon");
    this.quoteImage = requiredElement("#quote-image");
    this.quotePrefix = requiredElement("#quote-prefix");
    this.quoteSource = requiredElement("#quote-source");
    this.quoteText = requiredElement("#quote-text");
    this.clearQuoteButton = requiredElement("#clear-quote");
    this.emptyState = requiredElement("#chat-empty");
    this.messagesElement = requiredElement("#chat-messages");
    this.suggestionsElement = requiredElement("#chat-suggestions");
    this.composer = requiredElement("#chat-composer");
    this.sendButton = requiredElement("#send-message");
    this.stopButton = requiredElement("#stop-message");
    this.errorElement = requiredElement("#chat-error");
    this.retryButton = requiredElement("#retry-message");
    this.attachButton = requiredElement("#attach-area");
    this.modelChip = requiredElement("#model-chip");
    this.modelChipLabel = requiredElement("#model-chip-label");
    this.modelMenu = requiredElement("#model-menu");
    this.modelSearch = requiredElement("#model-search");
    this.modelList = requiredElement("#model-list");
    this.attachFile = requiredElement("#attach-file");
    this.attachMenu = requiredElement("#attach-menu");
    this.currentPdfOption = requiredElement("#use-current-pdf");
    this.attachPdfName = requiredElement("#attach-pdf-name");
    this.selectAreaOption = requiredElement("#attach-select-area");
    this.uploadOption = requiredElement("#attach-upload");
    this.attachDocuments = requiredElement("#attach-documents");
    this.documentAttachments = requiredElement("#document-attachments");
    this.bind();
  }

  private readonly getSettings: () => AISettings;
  private readonly contextUsage = requiredElement<HTMLElement>("#context-usage");
  private contextWindow: number | null = null;
  private contextDocumentPrefix = "";
  private contextRevision = 0;
  private readonly documentReads = new WeakMap<DocumentAttachment, Promise<{ name: string; text: string } | null>>();

  private refreshContext(): void {
    const question = this.composer.value.trim();
    const hasDraft = question.length > 0 || this.activeImage !== null
      || this.activeQuote !== null || this.contextDocumentPrefix.length > 0;
    let tokens = this.messages.reduce((sum, message) => sum + estimatedTokens(message.content), 0);
    if (hasDraft) {
      const draft = this.contextDocumentPrefix.length > 0
        ? this.contextDocumentPrefix + question
        : buildContextMessage(question, this.activeQuote);
      const content = this.activeImage === null ? draft : buildImageMessage(draft, this.activeImage.dataUrl);
      tokens += estimatedTokens(withPageContext(content, buildPageContext(this.documentName, this.getPageLocation())));
    }
    const total = `~${compactTokens(tokens)}`;
    this.contextUsage.textContent = this.contextWindow === null
      ? `${total} token`
      : `${total} / ${compactTokens(this.contextWindow)} (${Math.round(tokens / this.contextWindow * 100)}%)`;
    this.contextUsage.title = t("chat.contextEstimate");
  }

  private readDocuments(documents: DocumentAttachment[]): Promise<Array<{ name: string; text: string }>> {
    return Promise.all(documents.map((document) => {
      const cached = this.documentReads.get(document);
      if (cached !== undefined) return cached;
      const read = (document.id === null ? this.getDocumentText() : this.getSharedDocumentText(document.id))
        .then((result) => result !== null && result.text.trim().length > 0
          ? { name: document.name, text: result.text }
          : null)
        .finally(() => { this.documentReads.delete(document); });
      this.documentReads.set(document, read);
      return read;
    })).then((results) => results.filter((result) => result !== null));
  }

  private refreshContextDocuments(): void {
    const revision = ++this.contextRevision;
    this.contextDocumentPrefix = "";
    this.refreshContext();
    if (this.attachedDocuments.length === 0) return;
    void this.readDocuments([...this.attachedDocuments]).then((documents) => {
      if (revision !== this.contextRevision || documents.length === 0) return;
      this.contextDocumentPrefix = buildDocumentsMessage("", documents);
      this.refreshContext();
    }).catch(() => {});
  }

  refreshModel(): void {
    const { model, baseUrl } = this.getSettings();
    this.modelChipLabel.textContent = model.length > 0
      ? friendlyModelName(model)
      : t("chat.chooseModel");
    this.modelChip.title = model;
    this.contextWindow = loadModelContextWindow(baseUrl, model.trim());
    this.refreshContext();
  }

  setDocumentName(name: string | null): void {
    this.documentName = name;
    this.attachPdfName.textContent = name === null || name.length === 0
      ? t("sidebar.thisPdf")
      : name;
    this.attachPdfName.title = name ?? "";
    const current = this.attachedDocuments.find((document) => document.id === null);
    if (current !== undefined) {
      current.name = name ?? t("sidebar.thisPdf");
    }
    if (this.activeImage !== null) {
      this.setAttachmentLabel(this.attachmentPrefix(), "sidebar.thisPdf", this.activeImage.name);
    } else if (this.activeQuote !== null) {
      this.setAttachmentLabel("sidebar.sharing", "sidebar.selectedText");
    }
    this.renderDocumentAttachments();
    this.activeSessionId = loadSessions(name ?? "")[0]?.id ?? null;
    this.restoreHistory(name);
    this.renderHistoryView();
    this.updateHeader();
    this.refreshStreaming();
  }

  refreshLanguage(): void {
    this.refreshModel();
    this.attachPdfName.textContent = this.documentName === null
      || this.documentName.length === 0
      ? t("sidebar.thisPdf")
      : this.documentName;
    if (this.activeImage !== null) {
      this.setAttachmentLabel(this.attachmentPrefix(), "sidebar.thisPdf", this.activeImage.name);
    } else if (this.activeQuote !== null) {
      this.setAttachmentLabel("sidebar.sharing", "sidebar.selectedText");
    }
    this.renderDocumentAttachments();
    if (this.lastSubmission !== null && !this.suggestionsElement.hidden) {
      this.renderSuggestions();
    }
    this.renderHistoryView();
    this.updateHeader();
  }

  setOpenDocuments(documents: SharedDocument[]): void {
    this.openDocuments = documents;
    this.renderAttachDocuments();
  }

  private clearAttachedDocuments(): void {
    if (this.attachedDocuments.length === 0) {
      return;
    }
    this.attachedDocuments = [];
    this.currentPdfOption.setAttribute("aria-checked", "false");
    this.renderDocumentAttachments();
    this.renderAttachDocuments();
    this.refreshContextDocuments();
  }

  private isDocumentAttached(id: string | null): boolean {
    return this.attachedDocuments.some((document) => document.id === id);
  }

  private toggleCurrentDocument(): void {
    const index = this.attachedDocuments.findIndex((document) => document.id === null);
    if (index >= 0) {
      this.attachedDocuments.splice(index, 1);
    } else {
      this.attachedDocuments.push({
        id: null,
        name: this.documentName ?? t("sidebar.thisPdf"),
      });
    }
    this.prepareDocumentAttachments();
  }

  private toggleSharedDocument(document: SharedDocument): void {
    const index = this.attachedDocuments.findIndex((candidate) => candidate.id === document.id);
    if (index >= 0) {
      this.attachedDocuments.splice(index, 1);
    } else {
      this.attachedDocuments.push({ id: document.id, name: document.name });
    }
    this.prepareDocumentAttachments();
  }

  private removeDocument(document: DocumentAttachment): void {
    const index = this.attachedDocuments.indexOf(document);
    if (index >= 0) {
      this.attachedDocuments.splice(index, 1);
    }
    this.currentPdfOption.setAttribute(
      "aria-checked",
      String(this.isDocumentAttached(null)),
    );
    this.renderDocumentAttachments();
    this.renderAttachDocuments();
    this.refreshContextDocuments();
  }

  private prepareDocumentAttachments(): void {
    if (this.activeQuote !== null) {
      this.clearQuoteOrImage();
    }
    this.currentPdfOption.setAttribute(
      "aria-checked",
      String(this.isDocumentAttached(null)),
    );
    this.renderDocumentAttachments();
    this.renderAttachDocuments();
    this.refreshContextDocuments();
    this.setHistoryView(false);
    this.open();
  }

  private renderDocumentAttachments(): void {
    this.documentAttachments.replaceChildren();
    if (this.attachedDocuments.length === 0) {
      this.documentAttachments.hidden = true;
      return;
    }
    for (const document of this.attachedDocuments) {
      const card = window.document.createElement("section");
      card.className = "document-attachment";
      const icon = window.document.createElement("span");
      icon.className = "document-attachment-icon";
      icon.setAttribute("aria-hidden", "true");
      const label = window.document.createElement("span");
      label.className = "document-attachment-label";
      const name = window.document.createElement("strong");
      name.textContent = document.name;
      name.title = document.name;
      const prefix = window.document.createElement("span");
      prefix.textContent = t("sidebar.sharing");
      const remove = window.document.createElement("button");
      remove.type = "button";
      remove.className = "document-attachment-remove";
      remove.setAttribute("aria-label", t("chat.removeAria"));
      remove.textContent = "×";
      remove.addEventListener("click", () => this.removeDocument(document));
      label.append(prefix, name);
      card.append(icon, label, remove);
      this.documentAttachments.append(card);
    }
    this.documentAttachments.hidden = false;
  }

  private renderAttachDocuments(): void {
    const others = this.openDocuments.filter((document) => !document.current);
    this.attachDocuments.replaceChildren();
    if (others.length === 0) {
      this.attachDocuments.hidden = true;
      return;
    }
    const heading = document.createElement("div");
    heading.className = "attach-menu-heading";
    heading.textContent = t("chat.otherOpenPdfs");
    this.attachDocuments.append(heading);
    for (const doc of others) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "attach-menu-item";
      item.dataset.documentId = doc.id;
      item.setAttribute("role", "menuitemcheckbox");
      item.setAttribute("aria-checked", String(this.isDocumentAttached(doc.id)));
      const icon = document.createElement("span");
      icon.className = "attach-menu-icon attach-menu-icon-pdf";
      icon.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "attach-menu-text";
      const name = document.createElement("strong");
      name.textContent = doc.name;
      name.title = doc.name;
      const detail = document.createElement("span");
      detail.textContent = t("chat.openPdf");
      text.append(name, detail);
      const check = document.createElement("span");
      check.className = "attach-menu-check";
      check.setAttribute("aria-hidden", "true");
      check.textContent = "✓";
      item.append(icon, text, check);
      this.attachDocuments.append(item);
    }
    this.attachDocuments.hidden = false;
  }

  previewSelection(quote: string): void {
    this.setQuote(quote);
  }

  discardSelectionPreview(quote: string): void {
    if (this.activeQuote === quote) {
      this.clearQuoteOrImage();
    }
  }

  attachImage(image: ImageAttachment): void {
    this.activeImage = image;
    this.activeQuote = null;
    this.quoteImage.src = image.dataUrl;
    this.quoteImage.hidden = false;
    this.quoteIcon.hidden = true;
    this.quoteText.hidden = true;
    this.setAttachmentLabel(this.attachmentPrefix(), "sidebar.thisPdf", image.name);
    this.quoteCard.hidden = false;
    this.refreshContext();
    this.setHistoryView(false);
    this.open();
  }

  handleSelectionRequest(request: SelectionRequest): void {
    this.setQuote(request.quote);
    this.setHistoryView(false);
    this.open();
    const question = request.action === "custom"
      ? request.question ?? ""
      : promptForSelectionAction(request.action);
    if (question.length > 0) {
      void this.submit(question);
    }
  }

  clearSelection(): void {
    this.clearAttachedDocuments();
    this.clearQuoteOrImage();
  }

  private clearQuoteOrImage(): void {
    this.activeQuote = null;
    this.activeImage = null;
    this.quoteImage.hidden = true;
    this.quoteImage.removeAttribute("src");
    this.quoteCard.hidden = true;
    this.quoteText.hidden = true;
    this.quoteText.textContent = "";
    window.getSelection()?.removeAllRanges();
    this.refreshContext();
  }

  open(): void {
    this.workspace.dataset.sidebarOpen = "true";
    this.toggleButton?.setAttribute("aria-expanded", "true");
    this.root.removeAttribute("inert");
  }

  toggle(focusTarget: HTMLElement = this.composer): void {
    if (this.workspace.dataset.sidebarOpen === "true") {
      this.close();
    } else {
      this.open();
      const last = this.lastSidebarFocus;
      const restore = last !== this.closeButton && this.root.contains(last) &&
        last?.closest("[hidden]") === null ? last : focusTarget;
      restore.focus();
    }
  }

  private close(): void {
    this.workspace.dataset.sidebarOpen = "false";
    this.toggleButton?.setAttribute("aria-expanded", "false");
    this.root.setAttribute("inert", "");
    (this.toggleButton ?? this.viewerScroll).focus({ preventScroll: true });
  }

  private bind(): void {
    this.root.addEventListener("focusin", (event) => {
      if (event.target instanceof HTMLElement && event.target !== this.closeButton) {
        this.lastSidebarFocus = event.target;
      }
    });
    this.toggleButton?.addEventListener("click", () => this.toggle());
    this.closeButton.addEventListener("click", () => this.close());
    this.newChatButton.addEventListener("click", () => this.newChat());
    this.historyToggle.addEventListener("click", () => this.setHistoryView(!this.historyViewOpen));
    this.historyList.addEventListener("click", (event) => this.handleHistoryClick(event));
    this.messagesElement.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".message-revert")) {
        this.openRevertDialog(event);
        return;
      }
      const bubble = target?.closest<HTMLButtonElement>(".message-bubble");
      const message = bubble?.closest<HTMLElement>(".chat-message.user");
      if (bubble && !bubble.disabled && message) {
        const selected = this.selectedMessage === message;
        this.hideMessageAction();
        if (!selected) {
          this.selectedMessage = message;
          bubble.setAttribute("aria-expanded", "true");
          message.querySelector<HTMLButtonElement>(".message-revert")!.hidden = false;
        }
      }
    });
    this.messagesElement.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLButtonElement && event.target.classList.contains("message-bubble")
        && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        if (!event.repeat) {
          event.target.click();
        }
      }
    });
    document.addEventListener("click", (event) => {
      if (event.target instanceof Node && !this.revertDialog.contains(event.target)
        && !this.selectedMessage?.contains(event.target)) {
        this.hideMessageAction();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        const bubble = this.selectedMessage?.querySelector<HTMLButtonElement>(".message-bubble");
        const actionFocused = document.activeElement?.classList.contains("message-revert");
        this.hideMessageAction();
        if (actionFocused && !this.revertDialog.open) {
          bubble?.focus();
        }
      }
    });
    this.confirmRevert.addEventListener("click", () => this.revertMessages());
    requiredElement("#cancel-revert-message").addEventListener("click", () => this.revertDialog.close());
    this.revertDialog.addEventListener("close", () => {
      const source = this.revertTarget?.button;
      this.revertTarget = null;
      if (source?.isConnected && !source.disabled) {
        if (source.hidden) {
          source.parentElement?.querySelector<HTMLButtonElement>(".message-bubble")?.focus();
        } else {
          source.focus();
        }
      } else if (!this.historyViewOpen) {
        this.composer.focus();
      }
    });
    this.clearQuoteButton.addEventListener("click", () => this.clearQuoteOrImage());
    this.sendButton.addEventListener("click", () => void this.submitFromComposer());
    this.stopButton.addEventListener("click", () => this.pending?.controller.abort());
    this.retryButton.addEventListener("click", () => void this.retry());
    this.attachButton.addEventListener("click", () => this.toggleAttachMenu());
    this.attachDocuments.addEventListener("click", (event) => {
      const row = (event.target as Element).closest<HTMLElement>("[data-document-id]");
      const id = row?.dataset.documentId;
      const document = this.openDocuments.find((candidate) => candidate.id === id);
      if (document !== undefined) {
        this.toggleSharedDocument(document);
      }
    });
    this.currentPdfOption.addEventListener("click", () => this.toggleCurrentDocument());
    this.selectAreaOption.addEventListener("click", () => {
      this.closeAttachMenu();
      this.onSelectArea();
    });
    this.uploadOption.addEventListener("click", () => {
      this.closeAttachMenu();
      this.attachFile.click();
    });
    this.attachFile.addEventListener("change", () => void this.attachChosenFile());
    this.modelChip.addEventListener("click", () => this.toggleModelMenu());
    this.modelSearch.addEventListener("input", () => this.renderModelMenu());
    this.modelSearch.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.closeModelMenu();
        this.modelChip.focus();
      } else if (event.key === "Enter") {
        const first = this.modelList.querySelector<HTMLElement>("[data-model]");
        if (first?.dataset.model !== undefined) {
          this.selectModel(first.dataset.model);
        }
      }
    });
    this.modelList.addEventListener("click", (event) => {
      const pick = (event.target as Element).closest<HTMLElement>("[data-model]");
      if (pick?.dataset.model !== undefined) {
        this.selectModel(pick.dataset.model);
      }
    });
    document.addEventListener("pointerdown", (event) => {
      const target = event.target as Node;
      if (!this.modelMenu.hidden
        && !this.modelMenu.contains(target)
        && !this.modelChip.contains(target)) {
        this.closeModelMenu();
      }
      if (!this.attachMenu.hidden
        && !this.attachMenu.contains(target)
        && !this.attachButton.contains(target)) {
        this.closeAttachMenu();
      }
    });
    this.composer.addEventListener("input", () => {
      this.resizeComposer();
      this.refreshContext();
    });
    this.composer.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !this.modelMenu.hidden) {
        this.closeModelMenu();
        return;
      }
      if (event.key === "Escape" && !this.attachMenu.hidden) {
        this.closeAttachMenu();
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void this.submitFromComposer();
      }
    });
    this.bindResize();
    this.refreshModel();
  }

  private toggleModelMenu(): void {
    if (!this.modelMenu.hidden) {
      this.closeModelMenu();
      return;
    }
    this.modelMenu.hidden = false;
    this.modelChip.setAttribute("aria-expanded", "true");
    this.modelSearch.focus();
    this.renderModelMenu();
  }

  private renderModelMenu(): void {
    const models = loadFetchedModels(this.getSettings().baseUrl);
    if (models.length === 0) {
      this.renderMenuNote(t("chat.fetchModelsFirst"));
      return;
    }
    const matches = filterModels(models, this.modelSearch.value);
    if (matches.length === 0) {
      this.renderMenuNote(t("chat.noMatchingModels"));
      return;
    }
    const current = this.getSettings().model;
    this.modelList.replaceChildren(
      ...matches.map((model) => {
        const option = document.createElement("button");
        option.type = "button";
        option.setAttribute("role", "option");
        option.dataset.model = model;
        option.textContent = model;
        option.setAttribute("aria-selected", String(model === current));
        return option;
      }),
    );
  }

  private renderMenuNote(text: string): void {
    const note = document.createElement("p");
    note.className = "menu-note";
    note.textContent = text;
    this.modelList.replaceChildren(note);
  }

  private async attachChosenFile(): Promise<void> {
    const file = this.attachFile.files?.[0];
    this.attachFile.value = "";
    if (file === undefined) {
      return;
    }
    try {
      const isPdf = file.type === "application/pdf"
        || file.name.toLowerCase().endsWith(".pdf");
      const dataUrl = isPdf
        ? await pdfPageDataUrl(file)
        : await imageFileDataUrl(file);
      this.attachImage({
        dataUrl,
        pageNumber: 0,
        name: file.name,
        kind: isPdf ? "pdf" : "image",
      });
    } catch {
      this.showError(t("chat.attachFailed"));
    }
  }

  private selectModel(model: string): void {
    this.onModelChange(model);
    this.refreshModel();
    this.closeModelMenu();
    this.composer.focus();
  }

  private closeModelMenu(): void {
    this.modelMenu.hidden = true;
    this.modelChip.setAttribute("aria-expanded", "false");
    this.modelSearch.value = "";
  }

  private restoreHistory(name: string | null): void {
    this.messages = [];
    this.completedTurns = [];
    this.messagesElement.querySelectorAll(".chat-message").forEach((node) => node.remove());
    this.clearSuggestions();
    this.hideError();
    this.clearSelection();
    this.lastSubmission = null;
    const entries = name === null || this.activeSessionId === null
      ? []
      : loadChat(name, this.activeSessionId);
    for (const entry of entries) {
      const context: ChatMessage[] = [
        { role: "user", content: buildContextMessage(entry.question, entry.attachments?.[0]?.quote ?? null) },
        { role: "assistant", content: entry.answer },
      ];
      this.messages.push(...context);
      const element = this.appendMessage("user", entry.question, entry.attachments ?? []);
      this.completedTurns.push({ element, entry, context });
      this.appendMessage("assistant", entry.answer);
    }
    const pending = this.pending;
    if (pending !== null && this.isViewing(pending)) {
      pending.questionElement = this.appendMessage("user", pending.question, pending.attachments);
      pending.assistant = this.appendMessage("assistant", pending.content);
    }
    this.emptyState.hidden = entries.length > 0 || pending !== null && this.isViewing(pending);
    this.scrollToLatest();
    this.renderRevertActions();
    this.refreshStreaming();
  }

  private renderRevertActions(): void {
    this.hideMessageAction();
    this.messagesElement.querySelectorAll(".message-revert").forEach((button) => button.remove());
    this.messagesElement.querySelectorAll<HTMLButtonElement>(".message-bubble").forEach((bubble) => {
      bubble.disabled = true;
      bubble.removeAttribute("aria-controls");
    });
    const entries = this.documentName === null || this.activeSessionId === null
      ? []
      : loadChat(this.documentName, this.activeSessionId);
    if (entries.length === 0) {
      return;
    }
    const turns = this.completedTurns.slice(-entries.length);
    // Another window may have changed storage; do not guess which turn a button targets.
    if (JSON.stringify(turns.map((turn) => turn.entry)) !== JSON.stringify(entries)) {
      return;
    }
    this.completedTurns = turns;
    turns.forEach((turn, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "message-revert";
      button.dataset.revertIndex = String(index);
      button.id = `message-revert-${index}`;
      const icon = document.createElement("span");
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "↶";
      const label = document.createElement("span");
      label.dataset.i18n = "chat.revert";
      label.textContent = t("chat.revert");
      button.append(icon, label);
      button.hidden = true;
      button.disabled = this.pending !== null && this.isViewing(this.pending);
      const bubble = turn.element.querySelector<HTMLButtonElement>(".message-bubble")!;
      bubble.disabled = button.disabled;
      bubble.setAttribute("aria-controls", button.id);
      turn.element.append(button);
    });
  }

  private hideMessageAction(): void {
    this.selectedMessage?.querySelector(".message-bubble")?.setAttribute("aria-expanded", "false");
    const action = this.selectedMessage?.querySelector<HTMLButtonElement>(".message-revert");
    if (action) {
      action.hidden = true;
    }
    this.selectedMessage = null;
  }

  private openRevertDialog(event: Event): void {
    const button = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>("[data-revert-index]")
      : null;
    if (button === null || button.hidden || button.disabled || this.documentName === null
      || this.activeSessionId === null || this.pending !== null && this.isViewing(this.pending)) {
      return;
    }
    const index = Number(button.dataset.revertIndex);
    const entries = this.completedTurns.map((turn) => turn.entry);
    this.revertTarget = {
      name: this.documentName,
      sessionId: this.activeSessionId,
      index,
      entries,
      context: this.completedTurns.slice(0, index).flatMap((turn) => turn.context),
      button,
    };
    this.revertDialog.showModal();
    requiredElement("#cancel-revert-message").focus();
  }

  private revertMessages(): void {
    const target = this.revertTarget;
    if (target === null) {
      return;
    }
    if (target.name !== this.documentName || target.sessionId !== this.activeSessionId
      || this.pending !== null && this.isViewing(this.pending)
      || !truncateChat(target.name, target.sessionId, target.index, target.entries)) {
      this.revertDialog.close();
      this.showError(t("chat.revertFailed"));
      this.retryButton.hidden = true;
      return;
    }
    this.revertDialog.close();
    this.restoreHistory(this.documentName);
    // Retain the earlier live PDF/image context, not the removed turns.
    this.messages = target.context;
    this.refreshContext();
    this.completedTurns.forEach((turn, index) => {
      turn.context = target.context.slice(index * 2, index * 2 + 2);
    });
    this.renderHistoryView();
    this.updateHeader();
    this.composer.focus();
  }

  private isViewing(pending: PendingReply): boolean {
    return pending.documentName === this.documentName
      && pending.sessionId === this.activeSessionId;
  }

  // Settings can delete one document's history or all of it.
  clearHistory(name: string | null): void {
    if (name === this.documentName || name === null) {
      if (this.pending !== null && (name === null || this.pending.documentName === name)) {
        this.pending.controller.abort();
      }
      this.activeSessionId = loadSessions(this.documentName ?? "")[0]?.id ?? null;
      this.restoreHistory(this.documentName);
      this.renderHistoryView();
      this.updateHeader();
    }
  }

  private newChat(): void {
    this.activeSessionId = null;
    this.composer.value = "";
    this.composer.style.height = "";
    this.setHistoryView(false);
    this.restoreHistory(this.documentName);
    this.renderHistoryView();
    this.updateHeader();
    this.composer.focus();
  }

  private setHistoryView(open: boolean): void {
    this.hideMessageAction();
    this.historyViewOpen = open;
    this.historyView.hidden = !open;
    this.chatView.hidden = open;
    this.historyToggle.setAttribute("aria-expanded", String(open));
    if (open) {
      this.renderHistoryView();
      this.historyToggle.focus();
    } else {
      this.refreshStreaming();
    }
    this.updateHeader();
  }

  private handleHistoryClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const deleteButton = target.closest<HTMLElement>("[data-delete-session]");
    if (deleteButton?.dataset.deleteSession !== undefined) {
      this.deleteSession(deleteButton.dataset.deleteSession);
      return;
    }
    const openButton = target.closest<HTMLElement>("[data-session]");
    if (openButton?.dataset.session !== undefined) {
      this.activeSessionId = openButton.dataset.session;
      this.restoreHistory(this.documentName);
      this.renderHistoryView();
      this.updateHeader();
      this.setHistoryView(false);
    }
  }

  private deleteSession(id: string): void {
    if (this.documentName === null) {
      return;
    }
    if (this.pending?.documentName === this.documentName && this.pending.sessionId === id) {
      this.pending.controller.abort();
    }
    clearSession(this.documentName, id);
    if (this.activeSessionId === id) {
      this.activeSessionId = loadSessions(this.documentName)[0]?.id ?? null;
      this.restoreHistory(this.documentName);
    }
    this.renderHistoryView();
    this.updateHeader();
  }

  private renderHistoryView(): void {
    const sessions = this.documentName === null
      ? []
      : loadSessions(this.documentName);
    if (sessions.length === 0) {
      const empty = document.createElement("p");
      empty.className = "history-empty";
      empty.textContent = t("chat.noSessions");
      this.historyList.replaceChildren(empty);
      return;
    }
    this.historyList.replaceChildren(...sessions.map((session) => {
      const item = document.createElement("div");
      item.className = "history-row";
      item.dataset.active = String(session.id === this.activeSessionId);

      const open = document.createElement("button");
      open.type = "button";
      open.className = "history-open";
      open.dataset.session = session.id;
      open.title = session.title;
      const title = document.createElement("span");
      title.className = "history-title";
      title.textContent = session.title;
      const meta = document.createElement("span");
      meta.className = "history-meta";
      meta.textContent = activityTime(session.updatedAt);
      open.append(title, meta);

      const badge = document.createElement("span");
      badge.className = "history-badge";
      badge.textContent = t("chat.active");

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "history-delete";
      remove.dataset.deleteSession = session.id;
      remove.setAttribute("aria-label", t("chat.deleteSession", { title: session.title }));
      remove.textContent = "×";

      item.append(open, badge, remove);
      return item;
    }));
  }

  private updateHeader(): void {
    const session = this.activeSessionId === null
      ? undefined
      : loadSessions(this.documentName ?? "")
        .find((candidate) => candidate.id === this.activeSessionId);
    const pending = this.pending;
    const title = session?.title
      ?? (pending !== null && this.isViewing(pending) ? sessionTitle(pending.question) : null);
    this.headerSubtitle.textContent = this.historyViewOpen
      ? t("chat.sessions")
      : title ?? t("sidebar.subtitle");
    this.headerSubtitle.title = title ?? "";
  }

  private resizeComposer(): void {
    this.composer.style.height = "auto";
    this.composer.style.height = `${Math.min(this.composer.scrollHeight, 160)}px`;
  }

  private bindResize(): void {
    this.splitter.addEventListener("pointerdown", (event) => {
      this.splitter.setPointerCapture(event.pointerId);
    });
    this.splitter.addEventListener("pointermove", (event) => {
      if (!this.splitter.hasPointerCapture(event.pointerId)) {
        return;
      }
      const bounds = this.workspace.getBoundingClientRect();
      this.setSidebarWidth(bounds.right - event.clientX);
    });
    this.splitter.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
        return;
      }
      event.preventDefault();
      const current = Number.parseFloat(
        getComputedStyle(this.workspace).getPropertyValue("--sidebar-width"),
      ) || this.workspace.clientWidth * 0.3;
      this.setSidebarWidth(current + (event.key === "ArrowLeft" ? 16 : -16));
    });
  }

  private setSidebarWidth(requested: number): void {
    const width = sidebarWidth(requested, this.workspace.clientWidth);
    this.workspace.style.setProperty("--sidebar-width", `${width}px`);
    this.splitter.setAttribute("aria-valuenow", String(width));
  }

  private toggleAttachMenu(): void {
    if (!this.attachMenu.hidden) {
      this.closeAttachMenu();
      return;
    }
    this.closeModelMenu();
    this.attachMenu.hidden = false;
    this.attachButton.setAttribute("aria-expanded", "true");
    this.requestDocuments();
    this.renderAttachDocuments();
  }

  private closeAttachMenu(): void {
    this.attachMenu.hidden = true;
    this.attachButton.setAttribute("aria-expanded", "false");
  }

  private attachmentPrefix(): StringKey {
    return this.activeImage?.kind === "pdf" ? "sidebar.pdfExcerpt" : "sidebar.imageFrom";
  }

  private setAttachmentLabel(
    prefix: StringKey,
    fallback: StringKey,
    name?: string,
  ): void {
    const source = name ?? this.documentName;
    this.quotePrefix.textContent = t(prefix);
    this.quoteSource.textContent = source === null || source.length === 0
      ? t(fallback)
      : source;
    this.quoteSource.title = name ?? "";
  }

  private setQuote(quote: string): void {
    this.clearAttachedDocuments();
    this.activeQuote = quote;
    this.activeImage = null;
    this.quoteImage.hidden = true;
    this.quoteImage.removeAttribute("src");
    this.quoteIcon.hidden = false;
    this.quoteText.hidden = false;
    this.quoteText.textContent = quote;
    this.setAttachmentLabel("sidebar.sharing", "sidebar.selectedText");
    this.quoteCard.hidden = false;
    this.refreshContext();
  }

  private async submitFromComposer(): Promise<void> {
    const question = this.composer.value.trim();
    if (question.length === 0) {
      this.composer.focus();
      return;
    }
    this.composer.value = "";
    this.composer.style.height = "";
    this.refreshContext();
    await this.submit(question);
  }

  private async submit(question: string): Promise<void> {
    if (this.pending !== null) {
      this.showError(t("chat.busy"));
      return;
    }
    const settings = this.getSettings();
    if (settings.model.trim().length === 0) {
      this.showError(t("sidebar.noModel"));
      void this.toggleModelMenu();
      return;
    }

    const quote = this.activeQuote;
    const image = this.activeImage;
    const documents = [...this.attachedDocuments];
    const documentKey = documents
      .map((document) => `${document.id ?? "current"}:${document.name}`)
      .join("|");
    const conversation = this.messages;
    const documentName = this.documentName;
    const sessionId = this.activeSessionId;
    let content: ChatMessage["content"];
    if (documents.length > 0) {
      try {
        const available = await this.readDocuments(documents);
        if (available.length === 0) {
          this.showError(t("sidebar.noExtractableText"));
          return;
        }
        const text = buildDocumentsMessage(question, available);
        content = image === null ? text : buildImageMessage(text, image.dataUrl);
      } catch {
        this.showError(t("sidebar.noExtractableText"));
        return;
      }
    } else {
      content = image === null
        ? buildContextMessage(question, quote)
        : buildImageMessage(question, image.dataUrl);
    }
    // Extraction can finish after a revert, a session switch, or a different
    // attachment being chosen.
    const currentKey = this.attachedDocuments
      .map((document) => `${document.id ?? "current"}:${document.name}`)
      .join("|");
    if (this.messages !== conversation || this.documentName !== documentName
      || this.activeSessionId !== sessionId || this.pending !== null
      || currentKey !== documentKey || this.activeQuote !== quote
      || this.activeImage !== image) {
      return;
    }
    content = withPageContext(
      content,
      buildPageContext(this.documentName, this.getPageLocation()),
    );
    const attachments = messageAttachments(
      quote,
      image,
      documents,
      this.documentName,
    );
    this.clearSuggestions();
    this.lastSubmission = {
      question,
      quote,
      hasImage: attachments.length > 0,
      attachments,
    };
    this.messages.push({ role: "user", content });
    const questionElement = this.appendMessage("user", question, attachments);
    // A new chat gets its session id before the first answer arrives, so the
    // reply can be saved to it even after the user switches elsewhere.
    this.activeSessionId ??= createSessionId();
    const pending: PendingReply = {
      documentName: this.documentName ?? "",
      sessionId: this.activeSessionId,
      question,
      hasContext: this.lastSubmission.hasImage || quote !== null,
      controller: new AbortController(),
      content: "",
      assistant: null,
      questionElement,
      attachments,
    };
    this.pending = pending;
    // The attachment belongs to the message that was just sent, not to the
    // next question; the conversation history keeps its copy.
    this.clearSelection();
    await this.requestAssistant(settings, pending, [...this.messages]);
  }

  private async retry(): Promise<void> {
    if (this.lastSubmission === null || this.pending !== null || this.activeSessionId === null) {
      return;
    }
    const pending: PendingReply = {
      documentName: this.documentName ?? "",
      sessionId: this.activeSessionId,
      question: this.lastSubmission.question,
      hasContext: this.lastSubmission.hasImage || this.lastSubmission.quote !== null,
      controller: new AbortController(),
      content: "",
      assistant: null,
      questionElement: this.messagesElement.querySelector<HTMLElement>(".chat-message.user:last-of-type"),
      attachments: this.lastSubmission.attachments,
    };
    this.pending = pending;
    await this.requestAssistant(this.getSettings(), pending, [...this.messages]);
  }

  private async requestAssistant(
    settings: AISettings,
    pending: PendingReply,
    context: ChatMessage[],
  ): Promise<void> {
    this.refreshStreaming();
    this.hideError();
    const assistant = this.isViewing(pending)
      ? this.appendMessage("assistant", "")
      : null;
    pending.assistant = assistant;

    try {
      await streamChat(
        settings,
        context,
        pending.controller.signal,
        (delta) => {
          pending.content += delta;
          if (pending.assistant !== null) {
            pending.assistant.innerHTML = renderChatMarkdown(pending.content);
            this.scrollToLatest();
          }
        },
      );
      if (pending.documentName.length > 0 && pending.content.trim().length > 0) {
        appendEntry(
          pending.documentName,
          pending.sessionId,
          pending.question,
          pending.content,
          window.localStorage,
          Date.now(),
          pending.attachments,
        );
      }
      if (this.isViewing(pending)) {
        const answer: ChatMessage = { role: "assistant", content: pending.content };
        this.messages = [...context, answer];
        const questionMessage = context.at(-1);
        if (pending.questionElement !== null && questionMessage?.role === "user") {
          this.completedTurns.push({
            element: pending.questionElement,
            entry: makeEntry(pending.question, pending.content, pending.attachments),
            context: [questionMessage, answer],
          });
        }
        this.renderRevertActions();
        this.renderSuggestions();
      }
      this.renderHistoryView();
    } catch (error) {
      pending.assistant?.remove();
      if (this.isViewing(pending)) {
        const stopped = error instanceof DOMException && error.name === "AbortError";
        const imageHint = pending.hasContext
          ? ` ${t("sidebar.imageHint")}`
          : "";
        this.showError(
          stopped
            ? t("sidebar.stopped")
            : `${messageFrom(error)} ${t("sidebar.checkSettings")}${imageHint}`,
        );
      }
    } finally {
      if (this.pending === pending) {
        this.pending = null;
      }
      this.refreshStreaming();
      this.updateHeader();
    }
  }

  private renderSuggestions(): void {
    const hasContext = this.lastSubmission !== null
      && (this.lastSubmission.quote !== null || this.lastSubmission.hasImage);
    const buttons = followUpQuestions(hasContext).map((question) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = question;
      button.addEventListener("click", () => {
        this.clearSuggestions();
        void this.submit(question);
      });
      return button;
    });
    this.suggestionsElement.replaceChildren(...buttons);
    this.suggestionsElement.hidden = buttons.length === 0;
  }

  private clearSuggestions(): void {
    this.suggestionsElement.replaceChildren();
    this.suggestionsElement.hidden = true;
  }

  private appendMessage(
    role: "user" | "assistant",
    content: string,
    attachments: Array<MessageAttachment | ChatAttachment> = [],
  ): HTMLElement {
    this.emptyState.hidden = true;
    const article = document.createElement("article");
    article.className = `chat-message ${role}`;
    article.setAttribute("aria-label", role === "user" ? "You" : "Assistant");
    if (role === "user") {
      for (const attachment of attachments) {
        article.append(this.attachmentCard(attachment));
      }
      const bubble = document.createElement("button");
      bubble.type = "button";
      bubble.className = "message-bubble";
      bubble.textContent = content;
      bubble.disabled = true;
      bubble.setAttribute("aria-expanded", "false");
      article.append(bubble);
    } else if (content.length > 0) {
      article.innerHTML = renderChatMarkdown(content);
    } else {
      article.innerHTML = `<span class="streaming-placeholder">${t("sidebar.thinking")}</span>`;
    }
    this.messagesElement.append(article);
    this.scrollToLatest();
    return article;
  }

  private attachmentCard(attachment: MessageAttachment | ChatAttachment): HTMLElement {
    const card = document.createElement("section");
    card.className = "message-attachment";
    const row = document.createElement("span");
    row.className = "message-attachment-file";
    const imageUrl = "imageUrl" in attachment ? attachment.imageUrl : undefined;
    if (imageUrl !== undefined) {
      const thumb = document.createElement("img");
      thumb.className = "message-attachment-thumb";
      thumb.src = imageUrl;
      thumb.alt = "";
      row.append(thumb);
    } else if (!attachment.image) {
      const icon = document.createElement("span");
      icon.className = "message-attachment-icon";
      icon.setAttribute("aria-hidden", "true");
      row.append(icon);
    }
    const label = document.createElement("span");
    label.className = "message-attachment-label";
    const prefix = document.createElement("span");
    prefix.className = "message-attachment-prefix";
    prefix.textContent = t(ATTACHMENT_PREFIX[attachment.prefix]);
    const name = document.createElement("strong");
    name.className = "message-attachment-name";
    name.textContent = attachment.fileName ?? t("sidebar.thisPdf");
    name.title = attachment.fileName ?? "";
    label.append(prefix, name);
    row.append(label);
    card.append(row);
    if (attachment.quote !== null) {
      const quote = document.createElement("blockquote");
      quote.className = "message-attachment-quote";
      quote.textContent = attachment.quote;
      card.append(quote);
    }
    return card;
  }

  private refreshStreaming(): void {
    this.refreshContext();
    const streaming = this.pending !== null && this.isViewing(this.pending);
    if (streaming) {
      this.hideMessageAction();
    }
    this.sendButton.hidden = streaming;
    this.sendButton.disabled = streaming;
    this.composer.disabled = streaming;
    this.stopButton.hidden = !streaming;
    this.messagesElement.querySelectorAll<HTMLButtonElement>(".message-revert").forEach((button) => {
      button.disabled = streaming;
      const bubble = button.parentElement?.querySelector<HTMLButtonElement>(".message-bubble");
      if (bubble) {
        bubble.disabled = streaming;
      }
    });
    if (!streaming && !this.historyViewOpen) {
      this.composer.focus();
    }
  }

  private showError(message: string): void {
    this.errorElement.textContent = message;
    this.errorElement.hidden = false;
    this.retryButton.hidden = this.lastSubmission === null;
  }

  private hideError(): void {
    this.errorElement.hidden = true;
    this.retryButton.hidden = true;
  }

  private scrollToLatest(): void {
    this.messagesElement.scrollTop = this.messagesElement.scrollHeight;
  }
}

function requiredElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Missing sidebar element: ${selector}`);
  }
  return element;
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : t("ai.requestIncomplete");
}

function activityTime(timestamp: number): string {
  return new Intl.DateTimeFormat(activeLanguage(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}
