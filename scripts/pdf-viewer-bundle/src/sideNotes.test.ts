// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createDocumentStore, type DocumentStore } from "./documentStore";
import { isSideNote, SideNotesController, type SideNote } from "./sideNotes";

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function makeStore(): DocumentStore<SideNote> {
  return createDocumentStore<SideNote>(
    "notes",
    "b".repeat(64),
    isSideNote,
    memoryStorage(),
  );
}

function mount(store: DocumentStore<SideNote>, goToPage = vi.fn()) {
  const root = document.createElement("div");
  document.body.append(root);
  const controller = new SideNotesController(root, store, () => 12, goToPage);
  return { root, controller, goToPage };
}

function newNote(root: HTMLElement): void {
  root.querySelector<HTMLButtonElement>("[data-side-note-new]")!.click();
}

function body(root: HTMLElement): HTMLElement {
  return root.querySelector<HTMLElement>("[data-side-note-body]")!;
}

function type(root: HTMLElement, html: string): void {
  body(root).innerHTML = html;
  body(root).dispatchEvent(new Event("input", { bubbles: true }));
}

function stubExecCommand(
  impl: (command: string, showUi: boolean, value: string) => boolean,
): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(document, "execCommand");
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    writable: true,
    value: impl,
  });
  return () => {
    if (descriptor === undefined) {
      Reflect.deleteProperty(document, "execCommand");
    } else {
      Object.defineProperty(document, "execCommand", descriptor);
    }
  };
}

function failingStore(): {
  store: DocumentStore<SideNote>;
  backing: SideNote[];
  setFail: (fail: boolean) => void;
} {
  const backing: SideNote[] = [];
  let fail = true;
  return {
    backing,
    setFail(next) {
      fail = next;
    },
    store: {
      read: () => [...backing],
      upsert(item) {
        if (fail) {
          throw new Error("quota");
        }
        const index = backing.findIndex(({ id }) => id === item.id);
        if (index < 0) {
          backing.push(item);
        } else {
          backing[index] = item;
        }
      },
      remove(id) {
        const index = backing.findIndex((item) => item.id === id);
        if (index >= 0) {
          backing.splice(index, 1);
        }
      },
    },
  };
}

describe("SideNotesController", () => {
  it("creates a note from the current page and reopens it with its page intact", () => {
    const store = makeStore();
    const { root, controller, goToPage } = mount(store);

    newNote(root);
    expect(store.read()).toEqual([
      expect.objectContaining({ page: 12, body: "" }),
    ]);

    const editor = body(root);
    type(root, "Draft <strong>bold</strong>");
    expect(body(root)).toBe(editor);
    const saved = store.read()[0]!;
    expect(saved.page).toBe(12);
    expect(saved.body).toContain("Draft");
    expect(saved.body).toContain("<strong>bold</strong>");

    root.querySelector<HTMLElement>("[data-side-note-page-link]")!.click();
    expect(goToPage).toHaveBeenCalledWith(12);

    controller.destroy();
    root.remove();

    const reopened = mount(store);
    reopened.root.querySelector<HTMLButtonElement>("[data-side-note-id]")!.click();
    expect(body(reopened.root).textContent).toContain("Draft bold");
    expect(
      reopened.root.querySelector<HTMLElement>("[data-side-note-page-link]")!.dataset.page,
    ).toBe("12");
    reopened.controller.destroy();
  });

  it("restores a toggled checklist item as checked", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, '<ul><li><input type="checkbox"> item</li></ul>');
    body(root).querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
    expect(store.read()[0]!.body).toContain("checked");

    controller.destroy();
    root.remove();

    const reopened = mount(store);
    reopened.root.querySelector<HTMLButtonElement>("[data-side-note-id]")!.click();
    const checkbox = body(reopened.root).querySelector<HTMLInputElement>("input[type=checkbox]")!;
    expect(checkbox.checked).toBe(true);
    expect(checkbox.getAttribute("contenteditable")).toBe("false");
    reopened.controller.destroy();
  });

  it("strips scripts, links, styles and arbitrary attributes before persisting", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(
      root,
      '<script>alert(1)</script><img src="https://evil.test/x" onerror="alert(2)">'
        + '<a href="javascript:alert(3)">visible link</a>'
        + '<p style="color:red" onclick="alert(4)">safe text</p>',
    );

    const saved = store.read()[0]!.body.toLowerCase();
    expect(saved).not.toContain("<script");
    expect(saved).not.toContain("<img");
    expect(saved).not.toContain("javascript:");
    expect(saved).not.toContain("onerror");
    expect(saved).not.toContain("style=");
    expect(saved).not.toContain("onclick");
    expect(saved).toContain("visible link");
    expect(saved).toContain("safe text");
    controller.destroy();
  });

  it("keeps the draft, reports the failure and retries without claiming it saved", () => {
    const backing: SideNote[] = [];
    let fail = true;
    const store: DocumentStore<SideNote> = {
      read: () => [...backing],
      upsert(item) {
        if (fail) {
          throw new Error("quota");
        }
        const index = backing.findIndex(({ id }) => id === item.id);
        if (index < 0) {
          backing.push(item);
        } else {
          backing[index] = item;
        }
      },
      remove(id) {
        const index = backing.findIndex((item) => item.id === id);
        if (index >= 0) {
          backing.splice(index, 1);
        }
      },
    };
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "Unsaved draft");
    const error = root.querySelector<HTMLElement>("[data-side-note-error]")!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain("could not be saved");
    expect(root.querySelector<HTMLElement>("[data-side-note-status]")!.textContent)
      .toContain("could not be saved");
    expect(body(root).textContent).toBe("Unsaved draft");
    expect(backing).toHaveLength(0);

    fail = false;
    root.querySelector<HTMLButtonElement>("[data-side-note-retry]")!.click();
    expect(backing).toHaveLength(1);
    expect(backing[0]!.body).toContain("Unsaved draft");
    expect(error.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>("[data-side-note-status]")!.textContent)
      .toContain("Saved");
    controller.destroy();
  });

  it("blocks HTML drag and drop into the editor without changing the draft", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "Keep this draft");
    const editor = body(root);
    const before = store.read()[0]!.body;

    const dragover = new Event("dragover", { bubbles: true, cancelable: true });
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    editor.dispatchEvent(dragover);
    editor.dispatchEvent(drop);

    expect(dragover.defaultPrevented).toBe(true);
    expect(drop.defaultPrevented).toBe(true);
    expect(editor.textContent).toBe("Keep this draft");
    expect(store.read()[0]!.body).toBe(before);
    expect(editor.querySelector("img, script, iframe, object, embed")).toBeNull();
    controller.destroy();
  });

  it("restores the editor selection and refuses to save when formatting fails", () => {
    const store = makeStore();
    const upsert = vi.spyOn(store, "upsert");
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "Draft");
    const editor = body(root);
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(editor.firstChild!);
    selection.removeAllRanges();
    selection.addRange(range);
    editor.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    const bold = root.querySelector<HTMLButtonElement>('[data-side-note-format="bold"]')!;
    bold.focus();
    selection.removeAllRanges();

    const writes = upsert.mock.calls.length;
    const commands: string[] = [];
    const restore = stubExecCommand((command) => {
      commands.push(command);
      return command === "styleWithCSS";
    });
    bold.click();
    restore();

    expect(commands).toEqual(["styleWithCSS", "bold"]);
    expect(upsert.mock.calls.length).toBe(writes);
    expect(store.read()[0]!.body).toBe("Draft");
    expect(document.activeElement).toBe(editor);
    const error = root.querySelector<HTMLElement>("[data-side-note-error]")!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain("formatting could not be applied");
    expect(error.getAttribute("role")).toBe("alert");
    expect(root.querySelector<HTMLElement>("[data-side-note-status]")!.hidden).toBe(true);
    controller.destroy();
  });

  it("keeps the editor in the tab order and captures Tab selection before toolbar focus", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "<p>Bold word</p><p>Italic word</p><p>List item</p><p>Task</p>");
    const editor = body(root);
    expect(editor.tabIndex).toBe(0);
    const selection = window.getSelection()!;
    const seen: Array<{ command: string; text: string }> = [];
    const restore = stubExecCommand((command) => {
      if (selection.rangeCount > 0) {
        seen.push({ command, text: selection.getRangeAt(0).toString() });
      }
      return true;
    });

    for (const [format, text, command] of [
      ["bold", "Bold word", "bold"],
      ["italic", "Italic word", "italic"],
      ["bullets", "List item", "insertUnorderedList"],
    ] as const) {
      const paragraph = Array.from(editor.querySelectorAll("p"))
        .find((item) => item.textContent === text)!;
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      selection.removeAllRanges();
      selection.addRange(range);
      editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));

      const button = root.querySelector<HTMLButtonElement>(
        `[data-side-note-format="${format}"]`,
      )!;
      button.focus();
      selection.removeAllRanges();
      editor.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      document.dispatchEvent(new Event("selectionchange"));
      button.click();

      expect(seen).toContainEqual({ command, text });
    }
    restore();
    controller.destroy();
  });

  it("does not overwrite the Tab-captured range with a collapsed selectionchange", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "<p>Bold word</p>");
    const editor = body(root);
    const paragraph = editor.querySelector("p")!;
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    selection.removeAllRanges();
    selection.addRange(range);
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));

    // WK can deliver a collapsed selectionchange while the toolbar takes focus.
    const collapsed = document.createRange();
    collapsed.selectNodeContents(paragraph);
    collapsed.collapse(true);
    selection.removeAllRanges();
    selection.addRange(collapsed);
    document.dispatchEvent(new Event("selectionchange"));

    const bold = root.querySelector<HTMLButtonElement>('[data-side-note-format="bold"]')!;
    bold.focus();
    selection.removeAllRanges();
    let text = "";
    const restore = stubExecCommand((command) => {
      if (command === "bold") {
        text = window.getSelection()!.getRangeAt(0).toString();
      }
      return true;
    });
    bold.click();
    restore();

    expect(text).toBe("Bold word");
    controller.destroy();
  });

  it("keeps a fresh collapsed caret for normal editing", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "abc");
    const editor = body(root);
    editor.focus();
    const textNode = editor.firstChild as Text;
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.setStart(textNode, 3);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));

    const bold = root.querySelector<HTMLButtonElement>('[data-side-note-format="bold"]')!;
    bold.focus();
    selection.removeAllRanges();
    let caret: { collapsed: boolean; offset: number } | null = null;
    const restore = stubExecCommand((command) => {
      if (command === "bold") {
        const current = window.getSelection()!.getRangeAt(0);
        caret = { collapsed: current.collapsed, offset: current.startOffset };
      }
      return true;
    });
    bold.click();
    restore();

    expect(caret).toEqual({ collapsed: true, offset: 3 });
    controller.destroy();
  });

  it("inserts a valid checklist block after the active paragraph without deleting text", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "<p>Task</p><p>After</p>");
    const editor = body(root);
    const paragraph = editor.querySelector("p")!;
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    selection.removeAllRanges();
    selection.addRange(range);
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));

    const checklist = root.querySelector<HTMLButtonElement>("[data-side-note-checklist]")!;
    checklist.focus();
    selection.removeAllRanges();
    editor.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    document.dispatchEvent(new Event("selectionchange"));
    checklist.click();

    const list = editor.querySelector(":scope > ul")!;
    expect(list).not.toBeNull();
    expect(list.previousElementSibling).toBe(paragraph);
    expect(editor.querySelector("p > ul")).toBeNull();
    expect(list.querySelector(":scope > li > input[type=checkbox]")).not.toBeNull();
    expect(editor.querySelectorAll("li")).toHaveLength(1);
    expect(editor.textContent).toContain("Task");
    expect(editor.textContent).toContain("After");

    const saved = store.read()[0]!.body;
    expect(saved).toContain("<ul><li><input");
    expect(saved).not.toContain("<p><ul");

    controller.destroy();
    root.remove();
    const reopened = mount(store);
    reopened.root.querySelector<HTMLButtonElement>("[data-side-note-id]")!.click();
    expect(body(reopened.root).querySelector("ul > li > input[type=checkbox]")).not.toBeNull();
    reopened.controller.destroy();
  });

  it("inserts a checklist at the caret without deleting selected text", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "alpha beta");
    const editor = body(root);
    const textNode = editor.firstChild as Text;
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.setStart(textNode, 6);
    range.setEnd(textNode, 10);
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));

    const restore = stubExecCommand((command, _showUi, value) => {
      if (command === "insertHTML") {
        const current = window.getSelection()!.getRangeAt(0);
        expect(current.collapsed).toBe(true);
        expect(current.startOffset).toBe(6);
        const template = document.createElement("template");
        template.innerHTML = String(value);
        current.insertNode(template.content.cloneNode(true));
      }
      return true;
    });
    root.querySelector<HTMLButtonElement>("[data-side-note-checklist]")!.click();
    restore();

    const saved = store.read()[0]!.body;
    expect(saved).toContain("<input");
    expect(saved).toContain("beta");
    expect(editor.textContent).toContain("beta");
    controller.destroy();
  });

  it("keeps a failed note marked and warns while another note is edited", () => {
    const { store, backing, setFail } = failingStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "A draft");
    const warning = root.querySelector<HTMLElement>("[data-side-notes-warning]")!;
    const rows = () => Array.from(root.querySelectorAll<HTMLElement>("[data-side-note-id]"));
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toContain("1 note is not saved");
    expect(rows()[0]!.hasAttribute("data-side-note-unsaved")).toBe(true);
    expect(rows()[0]!.querySelector("[data-side-note-unsaved]")!.textContent)
      .toContain("Not saved");

    setFail(false);
    newNote(root);
    expect(warning.hidden).toBe(false);
    expect(rows()).toHaveLength(2);
    expect(rows()[1]!.hasAttribute("data-side-note-unsaved")).toBe(false);

    rows()[0]!.click();
    expect(body(root).textContent).toBe("A draft");
    expect(root.querySelector<HTMLElement>("[data-side-note-error]")!.getAttribute("role"))
      .toBe("group");

    root.querySelector<HTMLButtonElement>("[data-side-notes-retry]")!.click();
    expect(warning.hidden).toBe(true);
    expect(rows()[0]!.hasAttribute("data-side-note-unsaved")).toBe(false);
    expect(root.querySelector<HTMLElement>("[data-side-note-error]")!.hidden).toBe(true);
    expect(backing.some(({ body: saved }) => saved.includes("A draft"))).toBe(true);
    controller.destroy();
  });

  it("does not repeat the Saved live status on each keystroke", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    const status = root.querySelector<HTMLElement>("[data-side-note-status]")!;
    expect(status.textContent).toBe("Saved");
    const observer = new MutationObserver(() => {});
    observer.observe(status, { childList: true, characterData: true, subtree: true });

    type(root, "first");
    type(root, "second");

    expect(observer.takeRecords()).toHaveLength(0);
    expect(status.textContent).toBe("Saved");
    observer.disconnect();
    controller.destroy();
  });

  it("does not cancel drags outside the note editor", () => {
    const { root, controller } = mount(makeStore());

    const outside = root.querySelector<HTMLElement>("[data-side-note-new]")!;
    const dragover = new Event("dragover", { bubbles: true, cancelable: true });
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    outside.dispatchEvent(dragover);
    outside.dispatchEvent(drop);

    expect(dragover.defaultPrevented).toBe(false);
    expect(drop.defaultPrevented).toBe(false);
    controller.destroy();
  });

  it("deletes only after the inline confirmation", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    const confirm = root.querySelector<HTMLElement>("[data-side-note-confirm]")!;
    const remove = root.querySelector<HTMLButtonElement>("[data-side-note-delete]")!;
    const cancel = root.querySelector<HTMLButtonElement>("[data-side-note-cancel-delete]")!;
    remove.click();
    expect(confirm.hidden).toBe(false);
    expect(confirm.getAttribute("role")).toBe("region");
    expect(document.activeElement).toBe(cancel);
    cancel.click();
    expect(confirm.hidden).toBe(true);
    expect(document.activeElement).toBe(remove);
    expect(store.read()).toHaveLength(1);

    remove.click();
    root.querySelector<HTMLButtonElement>("[data-side-note-confirm-delete]")!.click();
    expect(store.read()).toHaveLength(0);
    expect(root.querySelector<HTMLElement>("[data-side-note-editor]")!.hidden).toBe(true);
    expect(document.activeElement)
      .toBe(root.querySelector<HTMLElement>("[data-side-note-new]"));
    controller.destroy();
  });

  it("cancels the delete confirmation from its buttons with Escape", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    const confirm = root.querySelector<HTMLElement>("[data-side-note-confirm]")!;
    const remove = root.querySelector<HTMLButtonElement>("[data-side-note-delete]")!;
    const confirmDelete = root.querySelector<HTMLButtonElement>("[data-side-note-confirm-delete]")!;
    remove.click();
    confirmDelete.focus();
    confirmDelete.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    expect(confirm.hidden).toBe(true);
    expect(document.activeElement).toBe(remove);
    expect(store.read()).toHaveLength(1);
    controller.destroy();
  });

  it("Escape from the editor hides it and focuses the note row", () => {
    const store = makeStore();
    const { root, controller } = mount(store);

    newNote(root);
    type(root, "Kept draft");
    const row = root.querySelector<HTMLButtonElement>("[data-side-note-id]")!;
    body(root).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    expect(root.querySelector<HTMLElement>("[data-side-note-editor]")!.hidden).toBe(true);
    expect(document.activeElement).toBe(row);
    expect(store.read()[0]!.body).toContain("Kept draft");
    controller.destroy();
  });

  it("rejects records with a missing page or non-string body", () => {
    expect(isSideNote({ id: "x", page: 0, body: "", updatedAt: 1 })).toBe(false);
    expect(isSideNote({ id: "x", page: 1, body: 3, updatedAt: 1 })).toBe(false);
    expect(isSideNote({ id: "x", page: 1, body: "", updatedAt: 1 })).toBe(true);
  });
});
