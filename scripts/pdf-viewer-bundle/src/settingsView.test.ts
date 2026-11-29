// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, saveFetchedModels, type AISettings } from "./settings";
import { SettingsController } from "./settingsView";

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = `
    <button id="settings-button" type="button">Settings</button>
    <dialog id="settings-dialog">
      <form id="settings-form" method="dialog">
        <input id="base-url" name="baseUrl">
        <span id="base-url-error"></span>
        <input id="api-key" name="apiKey" type="password">
        <button id="toggle-api-key" type="button">Show</button>
        <input id="model" name="model" list="model-options">
        <datalist id="model-options"></datalist>
        <span id="model-error"></span>
        <button id="fetch-models" type="button">Fetch models</button>
        <span id="model-status"></span>
        <select id="language" name="language">
          <option value="system">System</option>
          <option value="en">English</option>
          <option value="id">Bahasa Indonesia</option>
        </select>
        <select id="theme" name="theme">
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
        <span id="chat-history-size"></span>
        <div id="chat-history-list"></div>
        <button id="clear-chat-history" type="button">Clear all</button>
        <button id="cancel-settings" type="button">Cancel</button>
        <button id="close-settings" type="button">Close</button>
        <button type="submit">Save</button>
      </form>
    </dialog>
    <dialog id="clear-history-dialog">
      <button id="cancel-clear-history" type="button">Cancel</button>
      <button id="confirm-clear-history" type="button">Clear all history</button>
    </dialog>
  `;
  const dialog = document.querySelector<HTMLDialogElement>("#settings-dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  const confirmation = document.querySelector<HTMLDialogElement>("#clear-history-dialog")!;
  confirmation.showModal = () => confirmation.setAttribute("open", "");
  confirmation.close = () => confirmation.removeAttribute("open");
});

describe("SettingsController chat history", () => {
  it("lists documents, deletes one, and clears all", () => {
    localStorage.setItem("pdf-preview.chat-history.v1", JSON.stringify({
      "A.pdf": { updatedAt: 2, entries: [{ question: "Q", answer: "A" }] },
      "B.pdf": { updatedAt: 1, entries: [{ question: "Q1", answer: "A1" }, { question: "Q2", answer: "A2" }] },
    }));
    const cleared: (string | null)[] = [];
    const controller = new SettingsController(
      () => ({ ...DEFAULT_SETTINGS }),
      () => {},
      undefined,
      (name) => cleared.push(name),
    );
    document.querySelector<HTMLButtonElement>("#settings-button")!.click();

    const rows = document.querySelectorAll(".chat-history-row");
    expect(rows.length).toBe(2);
    expect(rows[0]?.querySelector(".chat-history-name")?.textContent).toBe("A.pdf");
    expect(document.querySelector("#chat-history-size")!.textContent).toContain("2 documents");
    expect(document.querySelector("#clear-chat-history")!.hasAttribute("disabled")).toBe(false);

    document.querySelector<HTMLButtonElement>('[data-chat-name="A.pdf"]')!.click();
    expect(cleared).toEqual(["A.pdf"]);
    expect(document.querySelectorAll(".chat-history-row").length).toBe(1);

    document.querySelector<HTMLButtonElement>("#clear-chat-history")!.click();
    expect(document.querySelector("#clear-history-dialog")!.hasAttribute("open")).toBe(true);
    expect(cleared).toEqual(["A.pdf"]);
    document.querySelector<HTMLButtonElement>("#confirm-clear-history")!.click();
    expect(cleared).toEqual(["A.pdf", null]);
    expect(document.querySelectorAll(".chat-history-row").length).toBe(0);
    expect(document.querySelector("#clear-chat-history")!.hasAttribute("disabled")).toBe(true);
    expect(document.querySelector(".field-help")?.textContent).toContain("No saved chats");
    controller.destroy();
  });

  it("keeps stored data when clear-all is cancelled and exposes the full filename on focus", () => {
    const name = "A_very_long_PDF_filename_with_all_of_its_original_characters.pdf";
    const stored = JSON.stringify({
      [name]: { updatedAt: 2, entries: [{ question: "Q", answer: "A" }] },
    });
    localStorage.setItem("pdf-preview.chat-history.v1", stored);
    const controller = new SettingsController(() => DEFAULT_SETTINGS, () => {});
    controller.open();
    const filename = document.querySelector<HTMLElement>(".chat-history-name")!;
    filename.focus();
    expect(document.activeElement).toBe(filename);
    expect(filename.title).toBe(name);
    const tooltip = document.getElementById(filename.getAttribute("aria-describedby")!);
    expect(tooltip?.textContent).toBe(name);
    expect(document.querySelector(".chat-history-delete")?.getAttribute("aria-label"))
      .toBe(`Delete chat history for ${name}`);
    document.querySelector<HTMLButtonElement>("#clear-chat-history")!.click();
    document.querySelector<HTMLButtonElement>("#cancel-clear-history")!.click();
    expect(localStorage.getItem("pdf-preview.chat-history.v1")).toBe(stored);
    controller.destroy();
  });
});

describe("SettingsController", () => {
  it("opens with current values, saves valid changes, and returns focus", () => {
    const saved: AISettings[] = [];
    const controller = new SettingsController(
      () => ({ ...DEFAULT_SETTINGS, model: "old-model" }),
      (settings) => saved.push(settings),
    );
    const trigger = document.querySelector<HTMLButtonElement>("#settings-button")!;

    trigger.click();
    expect(document.querySelector<HTMLInputElement>("#model")!.value).toBe("old-model");

    document.querySelector<HTMLInputElement>("#base-url")!.value = "https://example.test/v1";
    document.querySelector<HTMLInputElement>("#api-key")!.value = "key";
    document.querySelector<HTMLInputElement>("#model")!.value = "new-model";
    document.querySelector<HTMLSelectElement>("#theme")!.value = "dark";
    document.querySelector<HTMLSelectElement>("#language")!.value = "id";
    document.querySelector<HTMLFormElement>("#settings-form")!.requestSubmit();

    expect(saved).toEqual([{
      ...DEFAULT_SETTINGS,
      baseUrl: "https://example.test/v1",
      apiKey: "key",
      model: "new-model",
      theme: "dark",
      language: "id",
    }]);
    expect(document.querySelector("#settings-dialog")!.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(trigger);
    controller.destroy();
  });

  it("saves when the Save button is clicked", () => {
    const saved: AISettings[] = [];
    const controller = new SettingsController(
      () => ({ ...DEFAULT_SETTINGS, baseUrl: "https://example.test/v1", model: "model" }),
      (settings) => saved.push(settings),
    );
    document.querySelector<HTMLButtonElement>("#settings-button")!.click();
    document
      .querySelector<HTMLButtonElement>("#settings-form button[type=submit]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

    expect(saved).toHaveLength(1);
    expect(document.querySelector("#settings-dialog")!.hasAttribute("open")).toBe(false);
    controller.destroy();
  });

  it("saves a changed field when the dialog is submitted by its default button", () => {
    const saved: AISettings[] = [];
    const controller = new SettingsController(
      () => ({ ...DEFAULT_SETTINGS, baseUrl: "https://example.test/v1", model: "model" }),
      (settings) => saved.push(settings),
    );
    document.querySelector<HTMLButtonElement>("#settings-button")!.click();
    document.querySelector<HTMLSelectElement>("#theme")!.value = "dark";
    document.querySelector<HTMLSelectElement>("#language")!.value = "id";
    // A click on the form's only submit button (Enter in a field, or the button itself)
    // submits the form through the dialog without firing a submit event here.
    document.querySelector<HTMLFormElement>("#settings-form")!.requestSubmit();

    expect(saved).toHaveLength(1);
    expect(saved[0]?.theme).toBe("dark");
    controller.destroy();
  });

  it("keeps the drawer open and shows field errors for invalid settings", () => {
    const saved: AISettings[] = [];
    const controller = new SettingsController(
      () => DEFAULT_SETTINGS,
      (settings) => saved.push(settings),
    );

    document.querySelector<HTMLButtonElement>("#settings-button")!.click();
    document.querySelector<HTMLInputElement>("#base-url")!.value = "file:///tmp";
    document.querySelector<HTMLInputElement>("#model")!.value = "";
    document
      .querySelector<HTMLButtonElement>("#settings-form button[type=submit]")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

    expect(saved).toEqual([]);
    expect(document.querySelector("#settings-dialog")!.hasAttribute("open")).toBe(true);
    expect(document.querySelector("#base-url-error")!.textContent).toContain("http://");
    expect(document.querySelector("#model-error")!.textContent).toBe("Enter a model.");
    controller.destroy();
  });

  it("shows model discovery results and can reveal the API key", async () => {
    const controller = new SettingsController(
      () => DEFAULT_SETTINGS,
      () => {},
      async () => ["alpha", "zeta"],
    );

    document.querySelector<HTMLButtonElement>("#settings-button")!.click();
    document.querySelector<HTMLButtonElement>("#toggle-api-key")!.click();
    document.querySelector<HTMLButtonElement>("#fetch-models")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(document.querySelector<HTMLInputElement>("#api-key")!.type).toBe("text");
    expect(document.querySelector("#toggle-api-key")!.getAttribute("aria-label")).toBe("Hide API key");
    document.querySelector<HTMLButtonElement>("#toggle-api-key")!.click();
    expect(document.querySelector("#toggle-api-key")!.getAttribute("aria-label")).toBe("Show API key");
    expect(
      [...document.querySelectorAll<HTMLOptionElement>("#model-options option")]
        .map((option) => option.value),
    ).toEqual(["alpha", "zeta"]);
    expect(document.querySelector("#model-status")!.textContent).toBe("Found 2 models.");
    controller.destroy();
  });

  it("uses cached model IDs without fetching and closes without saving", () => {
    saveFetchedModels(DEFAULT_SETTINGS.baseUrl, ["cached-model"]);
    const saved: AISettings[] = [];
    const controller = new SettingsController(
      () => ({ ...DEFAULT_SETTINGS, model: "custom-id" }),
      (settings) => saved.push(settings),
      async () => { throw new Error("Must not fetch on open"); },
    );
    controller.open();
    expect(document.querySelector<HTMLInputElement>("#model")!.value).toBe("custom-id");
    expect(document.querySelector<HTMLOptionElement>("#model-options option")!.value).toBe("cached-model");
    document.querySelector<HTMLButtonElement>("#close-settings")!.click();
    expect(saved).toEqual([]);
    expect(document.querySelector("#settings-dialog")!.hasAttribute("open")).toBe(false);
    controller.destroy();
  });

  it("saves after fetching models without selecting one automatically", async () => {
    const saved: AISettings[] = [];
    const controller = new SettingsController(
      () => DEFAULT_SETTINGS, (settings) => saved.push(settings), async () => ["alpha", "zeta"],
    );
    controller.open();
    document.querySelector<HTMLButtonElement>("#fetch-models")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    document.querySelector<HTMLFormElement>("#settings-form")!.requestSubmit();
    expect(saved).toEqual([DEFAULT_SETTINGS]);
    expect(document.querySelector("#settings-dialog")!.hasAttribute("open")).toBe(false);
    controller.destroy();
  });

  it("does not use a model list cached for a different endpoint", () => {
    saveFetchedModels("https://other.example/v1", ["alpha"]);
    const saved: AISettings[] = [];
    const controller = new SettingsController(() => DEFAULT_SETTINGS, (settings) => saved.push(settings));
    controller.open();
    document.querySelector<HTMLFormElement>("#settings-form")!.requestSubmit();
    expect(saved).toEqual([]);
    expect(document.querySelector("#model-error")!.textContent).toBe("Enter a model.");
    controller.destroy();
  });
});
