// @vitest-environment jsdom
/// <reference types="vite/client" />
import { beforeEach, expect, it } from "vitest";
import html from "./index.html?raw";
import { DEFAULT_SETTINGS } from "./settings";
import { SidebarController } from "./sidebar";
import { SidebarPanels } from "./sidebarPanels";

beforeEach(() => {
  document.body.innerHTML = html;
});

it("lazily enables Notes and keeps the existing assistant view and draft when switching", () => {
  const root = document.querySelector<HTMLElement>("#ai-sidebar")!;
  const panels = new SidebarPanels(root);
  const notes = root.querySelector<HTMLButtonElement>("#notes-tab")!;
  const ai = root.querySelector<HTMLElement>("#assistant-panel")!;
  const notesPanel = root.querySelector<HTMLElement>("#notes-panel")!;
  const composer = root.querySelector<HTMLTextAreaElement>("#chat-composer")!;
  composer.value = "Keep this question";

  expect(notes.parentElement?.hidden).toBe(true);
  panels.setNotesAvailable(true);
  expect(notes.parentElement?.hidden).toBe(false);
  notes.click();
  expect(ai.hidden).toBe(true);
  expect(notesPanel.hidden).toBe(false);
  expect(notes.getAttribute("aria-selected")).toBe("true");
  notes.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  expect(document.activeElement?.id).toBe("assistant-tab");
  expect(notesPanel.hidden).toBe(true);
  expect(ai.hidden).toBe(false);
  expect(composer.value).toBe("Keep this question");
});

it("returns to the assistant when the document becomes unavailable", () => {
  const root = document.querySelector<HTMLElement>("#ai-sidebar")!;
  const panels = new SidebarPanels(root);
  const notes = root.querySelector<HTMLButtonElement>("#notes-tab")!;
  panels.setNotesAvailable(true);
  notes.click();
  panels.setNotesAvailable(false);
  expect(notes.parentElement?.hidden).toBe(true);
  expect(root.querySelector<HTMLElement>("#notes-panel")!.hidden).toBe(true);
  expect(root.querySelector<HTMLElement>("#assistant-panel")!.hidden).toBe(false);
});

it("brings a deliberate AI action back to the assistant without hiding the tab switcher", () => {
  const root = document.querySelector<HTMLElement>("#ai-sidebar")!;
  const panels = new SidebarPanels(root);
  const notes = root.querySelector<HTMLButtonElement>("#notes-tab")!;
  panels.setNotesAvailable(true);
  notes.click();
  panels.showAssistant();
  expect(notes.parentElement?.hidden).toBe(false);
  expect(root.querySelector<HTMLElement>("#notes-panel")!.hidden).toBe(true);
  expect(root.querySelector<HTMLElement>("#assistant-panel")!.hidden).toBe(false);
});

it("focuses the active Notes tab when reopening the reading sidebar", () => {
  localStorage.clear();
  const root = document.querySelector<HTMLElement>("#ai-sidebar")!;
  const panels = new SidebarPanels(root);
  const sidebar = new SidebarController(() => DEFAULT_SETTINGS);
  const notes = root.querySelector<HTMLButtonElement>("#notes-tab")!;
  panels.setNotesAvailable(true);
  notes.click();
  sidebar.toggle(panels.notesFocusTarget);
  expect(document.activeElement).toBe(notes);
});

it("moves focus to the viewer on close and restores the Notes editor on reopen", () => {
  localStorage.clear();
  const root = document.querySelector<HTMLElement>("#ai-sidebar")!;
  const panels = new SidebarPanels(root);
  const sidebar = new SidebarController(() => DEFAULT_SETTINGS);
  panels.setNotesAvailable(true);
  sidebar.open();
  root.querySelector<HTMLButtonElement>("#notes-tab")!.click();
  const editor = document.createElement("textarea");
  root.querySelector("#notes-panel")!.append(editor);
  editor.focus();
  sidebar.toggle();
  expect(document.activeElement?.id).toBe("viewer-scroll");
  sidebar.toggle(panels.notesFocusTarget);
  expect(document.activeElement).toBe(editor);
});
