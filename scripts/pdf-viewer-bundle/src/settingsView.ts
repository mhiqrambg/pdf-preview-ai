import { fetchModels } from "./aiClient";
import {
  clearAllChats,
  clearChat,
  historySize,
  listChats,
} from "./chatHistory";
import { t, type LanguagePreference } from "./i18n";
import {
  loadFetchedModels,
  saveFetchedModels,
  validateSettings,
  type AISettings,
  type ThemeMode,
} from "./settings";

type ModelLoader = (
  settings: AISettings,
  signal: AbortSignal,
  onContextWindows: (windows: Record<string, number>) => void,
) => Promise<string[]>;

export class SettingsController {
  private readonly dialog = requiredElement<HTMLDialogElement>("#settings-dialog");
  private readonly form = requiredElement<HTMLFormElement>("#settings-form");
  private readonly openButton = document.querySelector<HTMLButtonElement>("#settings-button");
  private readonly cancelButton = requiredElement<HTMLButtonElement>("#cancel-settings");
  private readonly closeButton = requiredElement<HTMLButtonElement>("#close-settings");
  private readonly baseUrl = requiredElement<HTMLInputElement>("#base-url");
  private readonly baseUrlError = requiredElement<HTMLElement>("#base-url-error");
  private readonly apiKey = requiredElement<HTMLInputElement>("#api-key");
  private readonly toggleAPIKey = requiredElement<HTMLButtonElement>("#toggle-api-key");
  private readonly model = requiredElement<HTMLInputElement>("#model");
  private readonly modelOptions = requiredElement<HTMLDataListElement>("#model-options");
  private readonly modelError = requiredElement<HTMLElement>("#model-error");
  private readonly fetchModelsButton = requiredElement<HTMLButtonElement>("#fetch-models");
  private readonly modelStatus = requiredElement<HTMLElement>("#model-status");
  private readonly theme = requiredElement<HTMLSelectElement>("#theme");
  private readonly language = requiredElement<HTMLSelectElement>("#language");
  private readonly chatHistorySize = requiredElement<HTMLElement>("#chat-history-size");
  private readonly chatHistoryList = requiredElement<HTMLElement>("#chat-history-list");
  private readonly clearChatHistory = requiredElement<HTMLButtonElement>("#clear-chat-history");
  private readonly clearHistoryDialog = requiredElement<HTMLDialogElement>("#clear-history-dialog");
  private readonly cancelClearHistory = requiredElement<HTMLButtonElement>("#cancel-clear-history");
  private readonly confirmClearHistory = requiredElement<HTMLButtonElement>("#confirm-clear-history");
  private readonly listeners = new AbortController();
  private modelRequest: AbortController | null = null;

  constructor(
    private readonly getSettings: () => AISettings,
    private readonly onSave: (settings: AISettings) => void,
    private readonly loadModels: ModelLoader = fetchModels,
    private readonly onHistoryChanged: (name: string | null) => void = () => {},
    private readonly onModelsFetched: () => void = () => {},
  ) {
    const signal = this.listeners.signal;
    this.openButton?.addEventListener("click", () => this.open(), { signal });
    this.cancelButton.addEventListener("click", () => this.close("cancel"), { signal });
    this.closeButton.addEventListener("click", () => this.close("cancel"), { signal });
    this.form.addEventListener("submit", this.handleSubmit, { signal });
    // A `method="dialog"` form closes without firing submit, so Save and Enter in a
    // field come through the dialog's `close` event instead.
    this.dialog.addEventListener("close", this.handleClose, { signal });
    this.toggleAPIKey.addEventListener("click", this.handleToggleAPIKey, { signal });
    this.fetchModelsButton.addEventListener("click", () => void this.handleFetchModels(), {
      signal,
    });
    this.dialog.addEventListener("cancel", this.handleCancel, { signal });
    this.clearChatHistory.addEventListener("click", this.handleClearAllHistory, { signal });
    this.chatHistoryList.addEventListener("click", this.handleDeleteHistory, { signal });
    this.cancelClearHistory.addEventListener("click", () => this.clearHistoryDialog.close(), { signal });
    this.confirmClearHistory.addEventListener("click", this.handleConfirmClearHistory, { signal });
    this.clearHistoryDialog.addEventListener("close", () => {
      (this.clearChatHistory.disabled ? this.cancelButton : this.clearChatHistory).focus();
    }, { signal });
  }

  open(): void {
    const settings = this.getSettings();
    this.baseUrl.value = settings.baseUrl;
    this.apiKey.value = settings.apiKey;
    this.apiKey.type = "password";
    this.updateAPIKeyLabel(false);
    this.model.value = settings.model;
    this.renderModelOptions(loadFetchedModels(settings.baseUrl));
    this.theme.value = settings.theme;
    this.language.value = settings.language;
    this.clearErrors();
    this.modelStatus.textContent = "";
    this.renderHistory();
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
    this.baseUrl.focus();
  }

  destroy(): void {
    this.listeners.abort();
    this.modelRequest?.abort();
  }

  private readonly handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    this.save();
  };

  private readonly handleClose = (): void => {
    if (this.dialog.returnValue === "cancel") {
      this.openButton?.focus();
      return;
    }
    this.save();
  };

  private save(): void {
    const settings = this.readSettings();
    const errors = validateSettings(settings);
    if (errors.model !== undefined && loadFetchedModels(settings.baseUrl).length > 0) {
      delete errors.model;
    }
    this.baseUrlError.textContent = errors.baseUrl ?? "";
    this.modelError.textContent = errors.model ?? "";
    this.baseUrl.setAttribute("aria-invalid", String(errors.baseUrl !== undefined));
    this.model.setAttribute("aria-invalid", String(errors.model !== undefined));
    if (errors.baseUrl !== undefined) {
      this.baseUrl.focus();
      return;
    }
    if (errors.model !== undefined) {
      this.model.focus();
      return;
    }
    this.onSave(settings);
    this.close("save");
  }

  private readonly handleToggleAPIKey = (): void => {
    const reveal = this.apiKey.type === "password";
    this.apiKey.type = reveal ? "text" : "password";
    this.updateAPIKeyLabel(reveal);
  };

  private updateAPIKeyLabel(reveal: boolean): void {
    const key = reveal ? "settings.hideApiKey" : "settings.showApiKey";
    this.toggleAPIKey.dataset.i18nAriaLabel = key;
    this.toggleAPIKey.dataset.i18nTitle = key;
    this.toggleAPIKey.setAttribute("aria-label", t(key));
    this.toggleAPIKey.title = t(key);
    this.toggleAPIKey.setAttribute("aria-pressed", String(reveal));
  }

  private readonly handleDeleteHistory = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest<HTMLButtonElement>("[data-chat-name]");
    const name = button?.dataset.chatName;
    if (name === undefined) {
      return;
    }
    clearChat(name);
    this.renderHistory();
    this.onHistoryChanged(name);
  };

  private readonly handleClearAllHistory = (): void => {
    if (!this.clearHistoryDialog.open) {
      this.clearHistoryDialog.showModal();
      this.cancelClearHistory.focus();
    }
  };

  private readonly handleConfirmClearHistory = (): void => {
    clearAllChats();
    this.renderHistory();
    this.onHistoryChanged(null);
    this.clearHistoryDialog.close();
  };

  private renderHistory(): void {
    const chats = listChats();
    this.chatHistorySize.textContent = chats.length === 0
      ? ""
      : t(chats.length === 1 ? "settings.chatHistorySizeOne" : "settings.chatHistorySize", {
        size: formatBytes(historySize()),
        count: chats.length,
      });
    this.clearChatHistory.disabled = chats.length === 0;
    if (chats.length === 0) {
      const empty = document.createElement("p");
      empty.className = "field-help";
      empty.textContent = t("settings.chatHistoryEmpty");
      this.chatHistoryList.replaceChildren(empty);
      return;
    }
    this.chatHistoryList.replaceChildren(...chats.map((chat, index) => {
      const row = document.createElement("div");
      row.className = "chat-history-row";
      const icon = document.createElement("span");
      icon.className = "settings-pdf-icon";
      icon.setAttribute("aria-hidden", "true");
      const details = document.createElement("div");
      details.className = "chat-history-details";
      const name = document.createElement("span");
      name.className = "chat-history-name";
      name.textContent = chat.name;
      name.title = chat.name;
      name.tabIndex = 0;
      const tooltip = document.createElement("span");
      tooltip.className = "filename-tooltip";
      tooltip.id = `history-filename-${index}`;
      tooltip.setAttribute("role", "tooltip");
      tooltip.textContent = chat.name;
      name.setAttribute("aria-describedby", tooltip.id);
      const count = document.createElement("span");
      count.className = "chat-history-count";
      count.textContent = t(
        chat.entries === 1 ? "settings.chatPairsOne" : "settings.chatPairs",
        { count: chat.entries },
      );
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "chat-history-delete";
      const deleteIcon = document.createElement("span");
      deleteIcon.className = "settings-icon settings-icon-trash";
      deleteIcon.setAttribute("aria-hidden", "true");
      remove.append(deleteIcon);
      remove.dataset.chatName = chat.name;
      remove.setAttribute("aria-label", t("settings.deleteChatAria", { name: chat.name }));
      remove.title = t("settings.deleteChatAria", { name: chat.name });
      details.append(name, tooltip, count);
      row.append(icon, details, remove);
      return row;
    }));
  }

  private readonly handleCancel = (event: Event): void => {
    event.preventDefault();
    this.close("cancel");
  };

  private async handleFetchModels(): Promise<void> {
    const settings = this.readSettings();
    const errors = validateSettings({ ...settings, model: settings.model || "placeholder" });
    this.baseUrlError.textContent = errors.baseUrl ?? "";
    this.baseUrl.setAttribute("aria-invalid", String(errors.baseUrl !== undefined));
    if (errors.baseUrl !== undefined) {
      this.baseUrl.focus();
      return;
    }

    this.modelRequest?.abort();
    this.modelRequest = new AbortController();
    this.fetchModelsButton.disabled = true;
    this.modelStatus.textContent = t("settings.loadingModels");
    try {
      let windows: Record<string, number> = {};
      const models = await this.loadModels(settings, this.modelRequest.signal, (values) => { windows = values; });
      saveFetchedModels(settings.baseUrl, models, undefined, windows);
      this.onModelsFetched();
      this.renderModelOptions(models);
      this.modelStatus.textContent = models.length === 0
        ? t("settings.noModels")
        : t(models.length === 1 ? "settings.foundOne" : "settings.foundMany", {
          count: models.length,
        });
    } catch (error) {
      if (!this.modelRequest.signal.aborted) {
        this.modelStatus.textContent = messageFrom(error);
      }
    } finally {
      this.fetchModelsButton.disabled = false;
      this.modelRequest = null;
    }
  }

  private renderModelOptions(models: string[]): void {
    this.modelOptions.replaceChildren(...models.map((id) => {
      const option = document.createElement("option");
      option.value = id;
      return option;
    }));
  }

  private readSettings(): AISettings {
    return {
      ...this.getSettings(),
      baseUrl: this.baseUrl.value.trim(),
      apiKey: this.apiKey.value,
      model: this.model.value.trim(),
      theme: readTheme(this.theme.value),
      language: readLanguage(this.language.value),
    };
  }

  private clearErrors(): void {
    this.baseUrlError.textContent = "";
    this.modelError.textContent = "";
    this.baseUrl.removeAttribute("aria-invalid");
    this.model.removeAttribute("aria-invalid");
  }

  private close(returnValue: "save" | "cancel"): void {
    this.modelRequest?.abort();
    if (this.dialog.open) {
      this.dialog.close(returnValue);
    }
    this.openButton?.focus();
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function readTheme(value: string): ThemeMode {
  return value === "light" || value === "dark" ? value : "system";
}

function readLanguage(value: string): LanguagePreference {
  return value === "en" || value === "id" ? value : "system";
}

function requiredElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Missing settings element: ${selector}`);
  }
  return element;
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : t("settings.fetchFailed");
}
