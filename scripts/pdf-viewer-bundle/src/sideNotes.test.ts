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
    root.querySelector<HTMLButtonElement>("[data-side-note-delete]")!.click();
    expect(confirm.hidden).toBe(false);
    root.querySelector<HTMLButtonElement>("[data-side-note-cancel-delete]")!.click();
    expect(confirm.hidden).toBe(true);
    expect(store.read()).toHaveLength(1);

    root.querySelector<HTMLButtonElement>("[data-side-note-delete]")!.click();
    root.querySelector<HTMLButtonElement>("[data-side-note-confirm-delete]")!.click();
    expect(store.read()).toHaveLength(0);
    expect(root.querySelector<HTMLElement>("[data-side-note-editor]")!.hidden).toBe(true);
    controller.destroy();
  });

  it("rejects records with a missing page or non-string body", () => {
    expect(isSideNote({ id: "x", page: 0, body: "", updatedAt: 1 })).toBe(false);
    expect(isSideNote({ id: "x", page: 1, body: 3, updatedAt: 1 })).toBe(false);
    expect(isSideNote({ id: "x", page: 1, body: "", updatedAt: 1 })).toBe(true);
  });
});
