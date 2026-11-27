// @vitest-environment jsdom
/// <reference types="vite/client" />

import { expect, it } from "vitest";
import html from "./index.html?raw";
import { appendEntry, loadChat } from "./chatHistory";
import { DEFAULT_SETTINGS } from "./settings";
import { SidebarController } from "./sidebar";

it("reveals one revert action with pointer or keyboard and confirms inclusive, session-scoped removal", () => {
  document.body.innerHTML = html;
  localStorage.clear();
  appendEntry("Paper.pdf", "a", "First", "A1", localStorage, 1);
  appendEntry("Paper.pdf", "a", "Second", "A2", localStorage, 2);
  appendEntry("Paper.pdf", "b", "Other session", "B", localStorage, 0);
  const dialog = document.querySelector<HTMLDialogElement>("#revert-message-dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => {
    dialog.removeAttribute("open");
    dialog.dispatchEvent(new Event("close"));
  };
  const sidebar = new SidebarController(() => DEFAULT_SETTINGS);
  sidebar.setDocumentName("Paper.pdf");
  sidebar.open();
  const bubbles = [...document.querySelectorAll<HTMLButtonElement>(".message-bubble")];
  const actions = [...document.querySelectorAll<HTMLButtonElement>(".message-revert")];
  const visible = () => actions.filter((button) => !button.hidden);
  expect(visible()).toHaveLength(0);
  expect(bubbles[0]?.tagName).toBe("BUTTON");
  bubbles[0]!.click();
  expect(visible()).toEqual([actions[0]]);
  expect(bubbles[0]!.getAttribute("aria-expanded")).toBe("true");
  expect(actions[0]!.textContent).toBe("↶Revert");
  expect(actions[0]!.querySelector("[aria-hidden=true]")?.textContent).toBe("↶");
  bubbles[0]!.click();
  expect(visible()).toHaveLength(0);
  bubbles[0]!.click();
  bubbles[1]!.click();
  expect(visible()).toEqual([actions[1]]);
  expect(bubbles[0]!.getAttribute("aria-expanded")).toBe("false");
  document.querySelector("#chat-composer")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(visible()).toHaveLength(0);
  bubbles[0]!.focus();
  bubbles[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  expect(visible()).toEqual([actions[0]]);
  actions[0]!.focus();
  actions[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(visible()).toHaveLength(0);
  expect(document.activeElement).toBe(bubbles[0]);
  bubbles[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
  expect(visible()).toEqual([actions[0]]);
  bubbles[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", repeat: true, bubbles: true, cancelable: true }));
  expect(visible()).toEqual([actions[0]]);
  actions[0]!.click();
  expect(dialog.open).toBe(true);
  expect(document.querySelector("#revert-message-description")!.textContent).toContain("This question, its answer");
  document.querySelector<HTMLButtonElement>("#cancel-revert-message")!.click();
  expect(loadChat("Paper.pdf", "a")).toHaveLength(2);
  expect(document.activeElement).toBe(actions[0]);
  bubbles[1]!.click();
  actions[1]!.click();
  document.querySelector<HTMLButtonElement>("#confirm-revert-message")!.click();
  expect(loadChat("Paper.pdf", "a")).toEqual([{ question: "First", answer: "A1" }]);
  expect(loadChat("Paper.pdf", "b")).toEqual([{ question: "Other session", answer: "B" }]);
  expect(document.querySelectorAll(".message-bubble")).toHaveLength(1);
  expect(document.querySelector<HTMLButtonElement>(".message-revert")!.hidden).toBe(true);
});
