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
type ErrorKind = "saveFailed" | "deleteFailed" | "formatFailed";

const formatKeys = {
  bold: "notes.bold",
  italic: "notes.italic",
  bullets: "notes.bullets",
} as const;

type Format = keyof typeof formatKeys;

export class SideNotesController {
  private readonly newButton: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly warning: HTMLElement;
  private readonly warningText: HTMLElement;
  private readonly retryAll: HTMLButtonElement;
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
  private selectionRange: { noteId: string; range: Range } | null = null;
  private selectionProtected = false;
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

    this.warning = document.createElement("div");
    this.warning.className = "side-notes-warning";
    this.warning.dataset.sideNotesWarning = "";
    this.warning.setAttribute("role", "note");
    this.warning.hidden = true;

    this.warningText = document.createElement("p");
    this.warningText.className = "side-notes-warning-text";

    this.retryAll = document.createElement("button");
    this.retryAll.type = "button";
    this.retryAll.className = "side-notes-retry-all";
    this.retryAll.dataset.sideNotesRetry = "";
    this.warning.append(this.warningText, this.retryAll);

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
    this.editorBody.tabIndex = 0;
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
    this.confirm.setAttribute("role", "region");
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
    container.append(toolbar, this.warning, this.list, this.empty, this.editor);
    this.root.replaceChildren(container);

    this.root.addEventListener("click", this.handleClick);
    this.root.addEventListener("input", this.handleInput);
    this.root.addEventListener("change", this.handleChange);
    this.root.addEventListener("paste", this.handlePaste);
    this.root.addEventListener("dragover", this.handleDrag);
    this.root.addEventListener("drop", this.handleDrag);
    this.root.addEventListener("keydown", this.handleKeyDown);
    this.root.addEventListener("mousedown", this.handleMouseDown);
    this.root.addEventListener("focusin", this.handleFocusIn);
    this.root.addEventListener("focusout", this.handleFocusOut);
    document.addEventListener("selectionchange", this.handleSelectionChange);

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
    this.retryAll.textContent = t("notes.retry");
    if (this.editing !== null) {
      this.pageLink.textContent = t("notes.page", { page: this.editing.page });
      this.pageLink.setAttribute("aria-label", t("notes.goToPage", { page: this.editing.page }));
    }
    for (const input of Array.from(
      this.editorBody.querySelectorAll<HTMLInputElement>("input[type=checkbox]"),
    )) {
      input.setAttribute("aria-label", t("notes.checklistItem"));
    }
    this.renderUnsaved();
    this.renderList();
    this.renderStatus(true);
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
    this.root.removeEventListener("focusin", this.handleFocusIn);
    this.root.removeEventListener("focusout", this.handleFocusOut);
    document.removeEventListener("selectionchange", this.handleSelectionChange);
    this.notes = [];
    this.unsaved.clear();
    this.editing = null;
    this.selectionRange = null;
    this.selectionProtected = false;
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
    this.selectionRange = null;
    this.selectionProtected = false;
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
    this.renderUnsaved();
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
    this.selectionRange = null;
    this.selectionProtected = false;
    this.editor.hidden = true;
    this.confirm.hidden = true;
    this.clearError();
    this.setStatus(null);
    this.renderList();
    this.renderUnsaved();
    const next = this.list.querySelector<HTMLButtonElement>("[data-side-note-id]");
    (next ?? this.newButton).focus();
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
      this.applyUnsaved(button, note);
      row.append(button);
      this.list.append(row);
    }
    this.empty.hidden = this.notes.length > 0;
    this.markSelected();
  }

  private applyUnsaved(button: HTMLElement, note: SideNote): void {
    const unsaved = this.unsaved.has(note.id);
    button.toggleAttribute("data-side-note-unsaved", unsaved);
    const badge = button.querySelector<HTMLElement>(".side-note-row-unsaved");
    if (!unsaved) {
      badge?.remove();
      return;
    }
    if (badge === null) {
      const created = document.createElement("span");
      created.className = "side-note-row-unsaved";
      created.dataset.sideNoteUnsaved = "";
      button.append(created);
      created.textContent = t("notes.unsavedBadge");
      return;
    }
    badge.textContent = t("notes.unsavedBadge");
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
    this.applyUnsaved(button, note);
  }

  private renderUnsaved(): void {
    const count = this.unsaved.size;
    this.warning.hidden = count === 0;
    if (count === 0) {
      this.warningText.textContent = "";
      return;
    }
    this.warningText.textContent = count === 1
      ? t("notes.unsavedOne")
      : t("notes.unsavedMany", { count });
  }

  private retryUnsaved(): void {
    const pending = this.notes.filter((note) => this.unsaved.has(note.id));
    let failed = false;
    for (const note of pending) {
      try {
        this.store.upsert(note);
        this.unsaved.delete(note.id);
        this.updateRow(note);
      } catch {
        failed = true;
      }
    }
    this.renderUnsaved();
    if (failed) {
      this.setStatus("saveFailed");
      if (this.editing !== null && this.unsaved.has(this.editing.id)) {
        this.setError("saveFailed");
      }
      return;
    }
    this.clearError();
    this.setStatus("saved");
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

  private renderStatus(force = false): void {
    if (this.statusKind === null) {
      this.status.hidden = true;
      return;
    }
    const text = t(statusKey(this.statusKind));
    if (!force && !this.status.hidden && this.status.textContent === text) {
      // Do not re-announce the same Saved state on every keystroke.
      return;
    }
    this.status.textContent = text;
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
    this.error.setAttribute("role", this.errorKind === "formatFailed" ? "alert" : "group");
    this.errorText.textContent = t(statusKey(this.errorKind));
    this.retry.hidden = this.errorKind !== "saveFailed";
    this.error.hidden = false;
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const target = (event.target as Element).closest<HTMLElement>(
      "[data-side-note-new], [data-side-note-id], [data-side-note-page-link], "
        + "[data-side-note-format], [data-side-note-checklist], [data-side-note-delete], "
        + "[data-side-note-confirm-delete], [data-side-note-cancel-delete], [data-side-note-retry], "
        + "[data-side-notes-retry]",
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
      this.cancelDelete.focus();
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
    if (target.dataset.sideNotesRetry !== undefined) {
      this.retryUnsaved();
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

  private readonly handleFocusIn = (event: FocusEvent): void => {
    if (event.target === this.editorBody || this.editorBody.contains(event.target as Node)) {
      this.selectionProtected = false;
    }
  };

  private readonly handleFocusOut = (event: FocusEvent): void => {
    if (event.target === this.editorBody || this.editorBody.contains(event.target as Node)) {
      this.captureSelection();
    }
  };

  private readonly handleSelectionChange = (): void => {
    this.captureSelection();
  };

  private captureSelection(force = false): void {
    const editing = this.editing;
    if (editing === null || (!force && this.selectionProtected)) {
      return;
    }
    const active = document.activeElement;
    if (
      !force
      && active !== this.editorBody
      && (active === null || !this.editorBody.contains(active))
    ) {
      // Toolbar focus collapses or clears the selection; keep the range
      // captured before focus moved.
      return;
    }
    const selection = window.getSelection();
    if (selection === null || selection.rangeCount === 0) {
      return;
    }
    const range = selection.getRangeAt(0);
    if (this.rangeInEditor(range)) {
      this.selectionRange = { noteId: editing.id, range: range.cloneRange() };
    }
  }

  private rangeInEditor(range: Range): boolean {
    return this.editorBody.contains(range.startContainer)
      && this.editorBody.contains(range.endContainer);
  }

  private restoreSelection(collapseToStart = false): boolean {
    const editing = this.editing;
    const selection = window.getSelection();
    if (editing === null || selection === null) {
      return false;
    }
    let currentRange: Range | null = null;
    if (selection.rangeCount > 0) {
      const current = selection.getRangeAt(0);
      if (this.rangeInEditor(current)) {
        currentRange = current.cloneRange();
      }
    }
    const saved = this.selectionRange;
    const savedRange = saved !== null
      && saved.noteId === editing.id
      && this.rangeInEditor(saved.range)
      ? saved.range.cloneRange()
      : null;
    let range: Range | null = null;
    if (currentRange !== null && savedRange !== null) {
      // A toolbar focus can collapse the window selection; prefer the
      // non-collapsed range captured on focusout in that case.
      range = currentRange.collapsed && !savedRange.collapsed
        ? savedRange
        : currentRange;
    } else {
      range = currentRange ?? savedRange;
    }
    if (range === null) {
      range = document.createRange();
      range.selectNodeContents(this.editorBody);
      range.collapse(false);
    }
    if (collapseToStart) {
      range.collapse(true);
    }
    this.editorBody.focus();
    selection.removeAllRanges();
    selection.addRange(range);
    this.selectionRange = { noteId: editing.id, range: range.cloneRange() };
    this.selectionProtected = false;
    return true;
  }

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
    if (event.key === "Escape" && !this.confirm.hidden) {
      this.confirm.hidden = true;
      this.deleteButton.focus();
      event.preventDefault();
      return;
    }
    const target = event.target;
    if (target !== this.editorBody && !this.editorBody.contains(target as Node)) {
      return;
    }
    if (event.key === "Tab") {
      // Capture before the browser moves focus to a toolbar button.
      this.selectionProtected = true;
      this.captureSelection(true);
      return;
    }
    if (event.key === "Escape") {
      if (this.errorKind === "saveFailed") {
        this.retry.focus();
        event.preventDefault();
        return;
      }
      const noteId = this.editing?.id;
      this.editor.hidden = true;
      this.editing = null;
      this.selectionRange = null;
      this.markSelected();
      const row = Array.from(
        this.list.querySelectorAll<HTMLButtonElement>("[data-side-note-id]"),
      ).find((item) => item.dataset.sideNoteId === noteId);
      (row ?? this.newButton).focus();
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
    if (typeof document.execCommand !== "function" || !this.restoreSelection()) {
      this.formatFailed();
      return;
    }
    if (format !== "bullets") {
      document.execCommand("styleWithCSS", false, "false");
    }
    const command = format === "bullets" ? "insertUnorderedList" : format;
    if (!document.execCommand(command, false)) {
      this.formatFailed();
      return;
    }
    this.clearError();
    this.saveDraft();
  }

  private insertChecklist(): void {
    // Collapse at the selection start so existing selected text is not deleted.
    if (!this.restoreSelection(true)) {
      this.formatFailed();
      return;
    }
    const editing = this.editing;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (editing === null || selection === null || range === null) {
      this.formatFailed();
      return;
    }

    const list = document.createElement("ul");
    const item = document.createElement("li");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("contenteditable", "false");
    input.setAttribute("aria-label", t("notes.checklistItem"));
    item.append(input);
    list.append(item);

    // Insert as a block; inserting a list inside a paragraph produces
    // nested/orphan list markup.
    const block = this.topLevelBlock(range.startContainer);
    if (block === null) {
      this.editorBody.append(list);
    } else {
      block.after(list);
    }

    const caret = document.createRange();
    caret.selectNodeContents(item);
    caret.collapse(false);
    this.editorBody.focus();
    selection.removeAllRanges();
    selection.addRange(caret);
    this.selectionRange = { noteId: editing.id, range: caret.cloneRange() };
    this.clearError();
    this.saveDraft();
  }

  private topLevelBlock(node: Node): HTMLElement | null {
    let current: Node | null = node;
    while (current !== null && current.parentNode !== this.editorBody) {
      current = current.parentNode;
    }
    return current instanceof HTMLElement ? current : null;
  }

  private formatFailed(): void {
    this.setError("formatFailed");
    this.setStatus(null);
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

function statusKey(kind: StatusKind | ErrorKind): StringKey {
  switch (kind) {
    case "saved":
      return "notes.saved";
    case "saveFailed":
      return "notes.saveFailed";
    case "readFailed":
      return "notes.readFailed";
    case "deleteFailed":
      return "notes.deleteFailed";
    case "formatFailed":
      return "notes.formatFailed";
  }
}
