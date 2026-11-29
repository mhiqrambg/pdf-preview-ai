import DOMPurify from "dompurify";
import { newDocumentItemId, type DocumentStore } from "./documentStore";
import { t, type StringKey } from "./i18n";

export interface SideNote {
  id: string;
  page: number;
  body: string;
  updatedAt: number;
}

export function isSideNote(value: unknown): value is SideNote {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string"
    && record.id.length > 0
    && typeof record.page === "number"
    && Number.isInteger(record.page)
    && record.page >= 1
    && typeof record.body === "string"
    && typeof record.updatedAt === "number"
    && Number.isFinite(record.updatedAt)
  );
}

const ALLOWED_TAGS = ["p", "div", "br", "strong", "b", "em", "i", "ul", "li", "input"];
const ALLOWED_ATTR = ["type", "checked"];

function sanitizeBody(html: string): string {
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  const template = document.createElement("template");
  template.innerHTML = clean;
  for (const input of Array.from(template.content.querySelectorAll("input"))) {
    if ((input.getAttribute("type") ?? "").toLowerCase() !== "checkbox") {
      input.remove();
      continue;
    }
    input.setAttribute("type", "checkbox");
    if (!input.hasAttribute("checked")) {
      input.removeAttribute("checked");
    }
  }
  return template.innerHTML;
}

function restoreCheckboxes(root: HTMLElement): void {
  for (const input of Array.from(root.querySelectorAll<HTMLInputElement>("input"))) {
    if (input.type !== "checkbox") {
      input.remove();
      continue;
    }
    input.checked = input.hasAttribute("checked");
    input.setAttribute("contenteditable", "false");
    input.setAttribute("aria-label", t("notes.checklistItem"));
  }
}

function plainText(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = sanitizeBody(html);
  return (template.content.textContent ?? "").replace(/\s+/g, " ").trim();
}

type StatusKind = "saved" | "saveFailed" | "readFailed" | "deleteFailed";
type ErrorKind = "saveFailed" | "deleteFailed";

const formatKeys = {
  bold: "notes.bold",
  italic: "notes.italic",
  bullets: "notes.bullets",
} as const;

type Format = keyof typeof formatKeys;

export class SideNotesController {
  private readonly newButton: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly list: HTMLUListElement;
  private readonly empty: HTMLElement;
  private readonly editor: HTMLElement;
  private readonly pageLink: HTMLButtonElement;
  private readonly editorBody: HTMLElement;
  private readonly error: HTMLElement;
  private readonly errorText: HTMLElement;
  private readonly retry: HTMLButtonElement;
  private readonly deleteButton: HTMLButtonElement;
  private readonly confirm: HTMLElement;
  private readonly confirmText: HTMLElement;
  private readonly confirmDelete: HTMLButtonElement;
  private readonly cancelDelete: HTMLButtonElement;
  private readonly checklistButton: HTMLButtonElement;
  private readonly formatButtons: Record<Format, HTMLButtonElement>;
  private notes: SideNote[] = [];
  private readonly unsaved = new Set<string>();
  private editing: SideNote | null = null;
  private statusKind: StatusKind | null = null;
  private errorKind: ErrorKind | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly store: DocumentStore<SideNote>,
    private readonly getPage: () => number,
    private readonly goToPage: (page: number) => void,
  ) {
    const container = document.createElement("div");
    container.className = "side-notes";

    const toolbar = document.createElement("div");
    toolbar.className = "side-notes-toolbar";

    this.newButton = document.createElement("button");
    this.newButton.type = "button";
    this.newButton.className = "side-notes-new";
    this.newButton.dataset.sideNoteNew = "";

    this.status = document.createElement("p");
    this.status.className = "side-notes-status";
    this.status.dataset.sideNoteStatus = "";
    this.status.setAttribute("role", "status");
    this.status.hidden = true;
    toolbar.append(this.newButton, this.status);

    this.list = document.createElement("ul");
    this.list.className = "side-notes-list";
    this.list.dataset.sideNoteList = "";

    this.empty = document.createElement("p");
    this.empty.className = "side-notes-empty";
    this.empty.dataset.sideNotesEmpty = "";
    this.empty.hidden = true;

    this.editor = document.createElement("section");
    this.editor.className = "side-note-editor";
    this.editor.dataset.sideNoteEditor = "";
    this.editor.hidden = true;
    this.editor.setAttribute("role", "group");

    const editorBar = document.createElement("div");
    editorBar.className = "side-note-bar";

    this.pageLink = document.createElement("button");
    this.pageLink.type = "button";
    this.pageLink.className = "side-note-page-link";
    this.pageLink.dataset.sideNotePageLink = "";

    const formatGroup = document.createElement("div");
    formatGroup.className = "side-note-formats";

    this.formatButtons = {
      bold: formatButton("bold"),
      italic: formatButton("italic"),
      bullets: formatButton("bullets"),
    };

    this.checklistButton = document.createElement("button");
    this.checklistButton.type = "button";
    this.checklistButton.className = "side-note-format";
    this.checklistButton.dataset.sideNoteChecklist = "";
    this.checklistButton.textContent = "☑";

    formatGroup.append(
      this.formatButtons.bold,
      this.formatButtons.italic,
      this.formatButtons.bullets,
      this.checklistButton,
    );
    editorBar.append(this.pageLink, formatGroup);

    this.editorBody = document.createElement("div");
    this.editorBody.className = "side-note-body";
    this.editorBody.dataset.sideNoteBody = "";
    this.editorBody.contentEditable = "true";
    this.editorBody.setAttribute("role", "textbox");
    this.editorBody.setAttribute("aria-multiline", "true");

    this.error = document.createElement("div");
    this.error.className = "side-note-error";
    this.error.dataset.sideNoteError = "";
    this.error.setAttribute("role", "alert");
    this.error.hidden = true;

    this.errorText = document.createElement("p");
    this.errorText.className = "side-note-error-text";

    this.retry = document.createElement("button");
    this.retry.type = "button";
    this.retry.dataset.sideNoteRetry = "";
    this.error.append(this.errorText, this.retry);

    const footer = document.createElement("div");
    footer.className = "side-note-footer";

    this.deleteButton = document.createElement("button");
    this.deleteButton.type = "button";
    this.deleteButton.className = "side-note-delete";
    this.deleteButton.dataset.sideNoteDelete = "";

    this.confirm = document.createElement("div");
    this.confirm.className = "side-note-confirm";
    this.confirm.dataset.sideNoteConfirm = "";
    this.confirm.setAttribute("role", "alertdialog");
    this.confirm.hidden = true;

    this.confirmDelete = document.createElement("button");
    this.confirmDelete.type = "button";
    this.confirmDelete.className = "side-note-confirm-delete";
    this.confirmDelete.dataset.sideNoteConfirmDelete = "";

    this.cancelDelete = document.createElement("button");
    this.cancelDelete.type = "button";
    this.cancelDelete.dataset.sideNoteCancelDelete = "";

    this.confirmText = document.createElement("p");
    this.confirmText.className = "side-note-confirm-text";
    this.confirmText.dataset.sideNoteConfirmText = "";
    const confirmActions = document.createElement("div");
    confirmActions.className = "side-note-confirm-actions";
    confirmActions.append(this.confirmDelete, this.cancelDelete);
    this.confirm.append(this.confirmText, confirmActions);
    footer.append(this.deleteButton, this.confirm);

    this.editor.append(editorBar, this.editorBody, this.error, footer);
    container.append(toolbar, this.list, this.empty, this.editor);
    this.root.replaceChildren(container);

    this.root.addEventListener("click", this.handleClick);
    this.root.addEventListener("input", this.handleInput);
    this.root.addEventListener("change", this.handleChange);
    this.root.addEventListener("paste", this.handlePaste);
    this.root.addEventListener("dragover", this.handleDrag);
    this.root.addEventListener("drop", this.handleDrag);
    this.root.addEventListener("keydown", this.handleKeyDown);
    this.root.addEventListener("mousedown", this.handleMouseDown);

    this.refreshLanguage();
    this.readNotes();
  }

  refreshLanguage(): void {
    this.newButton.textContent = t("notes.new");
    this.newButton.setAttribute("aria-label", t("notes.newAria"));
    this.list.setAttribute("aria-label", t("notes.list"));
    this.empty.textContent = t("notes.empty");
    this.editor.setAttribute("aria-label", t("notes.bodyLabel"));
    this.editorBody.setAttribute("aria-label", t("notes.bodyLabel"));
    this.editorBody.dataset.placeholder = t("notes.bodyPlaceholder");
    for (const format of Object.keys(this.formatButtons) as Format[]) {
      const button = this.formatButtons[format];
      button.setAttribute("aria-label", t(formatKeys[format]));
      button.title = t(formatKeys[format]);
    }
    this.checklistButton.setAttribute("aria-label", t("notes.checklist"));
    this.checklistButton.title = t("notes.checklist");
    this.deleteButton.textContent = t("notes.delete");
    this.deleteButton.setAttribute("aria-label", t("notes.delete"));
    this.confirm.setAttribute("aria-label", t("notes.deleteConfirm"));
    this.confirmText.textContent = t("notes.deleteConfirm");
    this.confirmDelete.textContent = t("notes.deleteAction");
    this.cancelDelete.textContent = t("settings.cancel");
    this.retry.textContent = t("notes.retry");
    if (this.editing !== null) {
      this.pageLink.textContent = t("notes.page", { page: this.editing.page });
      this.pageLink.setAttribute("aria-label", t("notes.goToPage", { page: this.editing.page }));
    }
    for (const input of Array.from(
      this.editorBody.querySelectorAll<HTMLInputElement>("input[type=checkbox]"),
    )) {
      input.setAttribute("aria-label", t("notes.checklistItem"));
    }
    this.renderList();
    this.renderStatus();
    this.renderError();
  }

  destroy(): void {
    this.root.removeEventListener("click", this.handleClick);
    this.root.removeEventListener("input", this.handleInput);
    this.root.removeEventListener("change", this.handleChange);
    this.root.removeEventListener("paste", this.handlePaste);
    this.root.removeEventListener("dragover", this.handleDrag);
    this.root.removeEventListener("drop", this.handleDrag);
    this.root.removeEventListener("keydown", this.handleKeyDown);
    this.root.removeEventListener("mousedown", this.handleMouseDown);
    this.notes = [];
    this.unsaved.clear();
    this.editing = null;
    this.root.replaceChildren();
  }

  private readNotes(): void {
    try {
      this.notes = this.store.read();
      this.renderList();
    } catch {
      // Keep whatever is cached so an unsaved draft is not thrown away.
      this.renderList();
      this.setStatus("readFailed");
    }
  }

  private createNote(): void {
    const note: SideNote = {
      id: newDocumentItemId(),
      page: this.getPage(),
      body: "",
      updatedAt: Date.now(),
    };
    this.notes.push(note);
    this.renderList();
    this.openEditor(note);
    this.persist(note);
    this.editorBody.focus();
  }

  private selectNote(id: string): void {
    const note = this.notes.find((item) => item.id === id);
    if (note === undefined) {
      return;
    }
    if (this.editing?.id === note.id) {
      this.editorBody.focus();
      return;
    }
    this.openEditor(note);
    this.editorBody.focus();
  }

  private openEditor(note: SideNote): void {
    this.editing = note;
    this.editor.hidden = false;
    this.editorBody.innerHTML = sanitizeBody(note.body);
    restoreCheckboxes(this.editorBody);
    this.pageLink.dataset.page = String(note.page);
    this.pageLink.textContent = t("notes.page", { page: note.page });
    this.pageLink.setAttribute("aria-label", t("notes.goToPage", { page: note.page }));
    this.confirm.hidden = true;
    this.clearError();
    this.setStatus(null);
    if (this.unsaved.has(note.id)) {
      this.setError("saveFailed");
      this.setStatus("saveFailed");
    }
    this.markSelected();
  }

  private saveDraft(): void {
    const editing = this.editing;
    if (editing === null) {
      return;
    }
    this.persist({ ...editing, body: this.readBody(), updatedAt: Date.now() });
  }

  private readBody(): string {
    for (const input of Array.from(
      this.editorBody.querySelectorAll<HTMLInputElement>("input[type=checkbox]"),
    )) {
      input.toggleAttribute("checked", input.checked);
    }
    return sanitizeBody(this.editorBody.innerHTML);
  }

  private persist(note: SideNote): void {
    this.editing = note;
    this.replaceCached(note);
    try {
      this.store.upsert(note);
      this.unsaved.delete(note.id);
      this.clearError();
      this.setStatus("saved");
    } catch {
      this.unsaved.add(note.id);
      this.setError("saveFailed");
      this.setStatus("saveFailed");
    }
    this.updateRow(note);
  }

  private removeNote(): void {
    const note = this.editing;
    if (note === null) {
      return;
    }
    try {
      this.store.remove(note.id);
    } catch {
      this.setError("deleteFailed");
      this.setStatus("deleteFailed");
      return;
    }
    this.notes = this.notes.filter((item) => item.id !== note.id);
    this.unsaved.delete(note.id);
    this.editing = null;
    this.editor.hidden = true;
    this.confirm.hidden = true;
    this.clearError();
    this.setStatus(null);
    this.renderList();
  }

  private replaceCached(note: SideNote): void {
    const index = this.notes.findIndex((item) => item.id === note.id);
    if (index < 0) {
      this.notes.push(note);
    } else {
      this.notes[index] = note;
    }
  }

  private renderList(): void {
    this.list.replaceChildren();
    for (const note of this.notes) {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "side-note-row";
      button.dataset.sideNoteId = note.id;

      const page = document.createElement("span");
      page.className = "side-note-row-page";
      page.textContent = t("notes.page", { page: note.page });

      const preview = document.createElement("span");
      preview.className = "side-note-row-preview";
      preview.dataset.sideNotePreview = "";
      const text = plainText(note.body);
      preview.textContent = text === "" ? t("notes.untitled") : text;

      button.append(page, preview);
      row.append(button);
      this.list.append(row);
    }
    this.empty.hidden = this.notes.length > 0;
    this.markSelected();
  }

  private updateRow(note: SideNote): void {
    const button = Array.from(
      this.list.querySelectorAll<HTMLElement>("[data-side-note-id]"),
    ).find((item) => item.dataset.sideNoteId === note.id);
    if (button === undefined) {
      return;
    }
    const preview = button.querySelector<HTMLElement>("[data-side-note-preview]");
    const text = plainText(note.body);
    if (preview !== null) {
      preview.textContent = text === "" ? t("notes.untitled") : text;
    }
    const page = button.querySelector<HTMLElement>(".side-note-row-page");
    if (page !== null) {
      page.textContent = t("notes.page", { page: note.page });
    }
  }

  private markSelected(): void {
    for (const button of Array.from(
      this.list.querySelectorAll<HTMLButtonElement>("[data-side-note-id]"),
    )) {
      if (button.dataset.sideNoteId === this.editing?.id) {
        button.setAttribute("aria-current", "true");
      } else {
        button.removeAttribute("aria-current");
      }
    }
  }

  private setStatus(kind: StatusKind | null): void {
    this.statusKind = kind;
    this.renderStatus();
  }

  private renderStatus(): void {
    if (this.statusKind === null) {
      this.status.hidden = true;
      return;
    }
    this.status.textContent = t(statusKey(this.statusKind));
    this.status.hidden = false;
  }

  private setError(kind: ErrorKind): void {
    this.errorKind = kind;
    this.renderError();
  }

  private clearError(): void {
    this.errorKind = null;
    this.renderError();
  }

  private renderError(): void {
    if (this.errorKind === null) {
      this.error.hidden = true;
      return;
    }
    this.errorText.textContent = t(statusKey(this.errorKind));
    this.retry.hidden = this.errorKind !== "saveFailed";
    this.error.hidden = false;
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const target = (event.target as Element).closest<HTMLElement>(
      "[data-side-note-new], [data-side-note-id], [data-side-note-page-link], "
        + "[data-side-note-format], [data-side-note-checklist], [data-side-note-delete], "
        + "[data-side-note-confirm-delete], [data-side-note-cancel-delete], [data-side-note-retry]",
    );
    if (target === null) {
      return;
    }
    if (target.dataset.sideNoteNew !== undefined) {
      this.createNote();
      return;
    }
    if (target.dataset.sideNoteId !== undefined) {
      this.selectNote(target.dataset.sideNoteId);
      return;
    }
    if (target.dataset.sideNotePageLink !== undefined) {
      if (this.editing !== null) {
        this.goToPage(this.editing.page);
      }
      return;
    }
    if (target.dataset.sideNoteFormat !== undefined) {
      this.runFormat(target.dataset.sideNoteFormat as Format);
      return;
    }
    if (target.dataset.sideNoteChecklist !== undefined) {
      this.insertChecklist();
      return;
    }
    if (target.dataset.sideNoteDelete !== undefined) {
      this.confirm.hidden = false;
      this.confirmDelete.focus();
      return;
    }
    if (target.dataset.sideNoteConfirmDelete !== undefined) {
      this.removeNote();
      return;
    }
    if (target.dataset.sideNoteCancelDelete !== undefined) {
      this.confirm.hidden = true;
      this.deleteButton.focus();
      return;
    }
    if (target.dataset.sideNoteRetry !== undefined) {
      this.saveDraft();
    }
  };

  private readonly handleInput = (event: Event): void => {
    if (event.target === this.editorBody) {
      this.saveDraft();
    }
  };

  private readonly handleChange = (event: Event): void => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement
      && target.type === "checkbox"
      && this.editorBody.contains(target)
    ) {
      this.saveDraft();
    }
  };

  private readonly handlePaste = (event: ClipboardEvent): void => {
    const target = event.target;
    if (target !== this.editorBody && !this.editorBody.contains(target as Node)) {
      return;
    }
    event.preventDefault();
    // Insert only plain text: pasted HTML cannot add remote loads or attributes.
    this.insertText(event.clipboardData?.getData("text/plain") ?? "");
    this.saveDraft();
  };

  private readonly handleDrag = (event: DragEvent): void => {
    const target = event.target;
    if (target === this.editorBody || this.editorBody.contains(target as Node)) {
      // Dropped HTML can load remote resources before the next sanitize.
      event.preventDefault();
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (target !== this.editorBody && !this.editorBody.contains(target as Node)) {
      return;
    }
    if (event.key === "Escape") {
      if (!this.confirm.hidden) {
        this.confirm.hidden = true;
        this.deleteButton.focus();
        event.preventDefault();
        return;
      }
      if (this.errorKind === "saveFailed") {
        this.retry.focus();
        event.preventDefault();
        return;
      }
      this.editor.hidden = true;
      this.editing = null;
      this.markSelected();
      event.preventDefault();
      return;
    }
    if (!event.metaKey && !event.ctrlKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "b" || key === "i") {
      event.preventDefault();
      this.runFormat(key === "b" ? "bold" : "italic");
    }
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    const target = event.target as Element;
    if (target.closest(".side-note-formats") !== null) {
      // Keep the text selection in the editor while pressing a format button.
      event.preventDefault();
    }
  };

  private runFormat(format: Format): void {
    if (typeof document.execCommand !== "function") {
      return;
    }
    const command = format === "bullets" ? "insertUnorderedList" : format;
    document.execCommand(command, false);
    this.saveDraft();
  }

  private insertChecklist(): void {
    this.insertHtml('<ul><li><input type="checkbox"> </li></ul>');
    restoreCheckboxes(this.editorBody);
    this.saveDraft();
  }

  private insertHtml(html: string): void {
    if (typeof document.execCommand === "function") {
      document.execCommand("insertHTML", false, html);
      return;
    }
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (range === null) {
      this.editorBody.append(document.createTextNode(plainText(html)));
      return;
    }
    const template = document.createElement("template");
    template.innerHTML = html;
    const fragment = template.content.cloneNode(true) as DocumentFragment;
    range.deleteContents();
    range.insertNode(fragment);
    range.collapse(false);
  }

  private insertText(text: string): void {
    if (typeof document.execCommand === "function") {
      document.execCommand("insertText", false, text);
      return;
    }
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (range === null) {
      this.editorBody.append(document.createTextNode(text));
      return;
    }
    const node = document.createTextNode(text);
    range.deleteContents();
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
  }
}

function formatButton(format: Format): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "side-note-format";
  button.dataset.sideNoteFormat = format;
  button.textContent = format === "bold" ? "B" : format === "italic" ? "I" : "•";
  if (format === "bold") {
    button.style.fontWeight = "700";
  }
  if (format === "italic") {
    button.style.fontStyle = "italic";
  }
  return button;
}

function statusKey(kind: StatusKind): StringKey {
  switch (kind) {
    case "saved":
      return "notes.saved";
    case "saveFailed":
      return "notes.saveFailed";
    case "readFailed":
      return "notes.readFailed";
    case "deleteFailed":
      return "notes.deleteFailed";
  }
}
