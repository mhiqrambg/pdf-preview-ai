import { isHighlightColor, type HighlightColor } from "./annotations";
import { t, type LanguagePreference } from "./i18n";

export type ThemeMode = "system" | "light" | "dark";
export type LibraryTab = "library" | "pages" | "outline";

export interface AISettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  theme: ThemeMode;
  language: LanguagePreference;
  libraryTab: LibraryTab;
  libraryWidth: number;
  librarySource: string;
  highlightColor: HighlightColor;
}

export const DEFAULT_LIBRARY_WIDTH = 240;
export const MIN_LIBRARY_WIDTH = 200;
export const MAX_LIBRARY_WIDTH = 320;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type SettingsErrors = Partial<Record<"baseUrl" | "model", string>>;

export const SETTINGS_STORAGE_KEY = "pdf-preview.ai-settings.v1";
export const FETCHED_MODELS_STORAGE_KEY = "pdf-preview.fetched-models.v1";

export const DEFAULT_SETTINGS: AISettings = {
  baseUrl: "http://localhost:11434/v1",
  apiKey: "",
  model: "",
  theme: "system",
  language: "system",
  libraryTab: "library",
  libraryWidth: DEFAULT_LIBRARY_WIDTH,
  librarySource: "all",
  highlightColor: "yellow",
};

export function loadSettings(
  storage: KeyValueStorage = window.localStorage,
): AISettings {
  const raw = storage.getItem(SETTINGS_STORAGE_KEY);
  if (raw === null) {
    return { ...DEFAULT_SETTINGS };
  }

  try {
    const value: unknown = JSON.parse(raw);
    if (!isSettings(value)) {
      return { ...DEFAULT_SETTINGS };
    }
    const stored = value as unknown as Record<string, unknown>;
    return {
      ...value,
      // Settings saved before the language existed keep following the system.
      language: stored.language === "en" || stored.language === "id"
        ? stored.language
        : "system",
      libraryTab: stored.libraryTab === "pages" || stored.libraryTab === "outline"
        ? stored.libraryTab
        : "library",
      libraryWidth: typeof stored.libraryWidth === "number"
        && stored.libraryWidth >= MIN_LIBRARY_WIDTH
        && stored.libraryWidth <= MAX_LIBRARY_WIDTH
        ? stored.libraryWidth
        : DEFAULT_LIBRARY_WIDTH,
      librarySource: typeof stored.librarySource === "string" ? stored.librarySource : "all",
      highlightColor: isHighlightColor(stored.highlightColor) ? stored.highlightColor : "yellow",
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(
  settings: AISettings,
  storage: KeyValueStorage = window.localStorage,
): void {
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

function modelCacheBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

// The composer reads the list Fetch models saved; it never calls /models itself.
export function saveFetchedModels(
  baseUrl: string,
  models: string[],
  storage: KeyValueStorage = window.localStorage,
  contextWindows: Record<string, number> = {},
): void {
  storage.setItem(
    FETCHED_MODELS_STORAGE_KEY,
    JSON.stringify({ baseUrl: modelCacheBaseUrl(baseUrl), models, contextWindows }),
  );
}

export function loadModelContextWindow(baseUrl: string, model: string): number | null {
  try {
    const record = JSON.parse(window.localStorage.getItem(FETCHED_MODELS_STORAGE_KEY) ?? "null");
    if (record?.baseUrl !== modelCacheBaseUrl(baseUrl) || !record.contextWindows
      || !Object.hasOwn(record.contextWindows, model)) {
      return null;
    }
    const capacity: unknown = record.contextWindows[model];
    return typeof capacity === "number" && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : null;
  } catch {
    return null;
  }
}

export function loadFetchedModels(
  baseUrl: string,
  storage: KeyValueStorage = window.localStorage,
): string[] {
  const raw = storage.getItem(FETCHED_MODELS_STORAGE_KEY);
  if (raw === null) {
    return [];
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) {
      return [];
    }
    const record = value as Record<string, unknown>;
    // Models fetched from another server are not valid for this one.
    if (record.baseUrl !== modelCacheBaseUrl(baseUrl) || !Array.isArray(record.models)) {
      return [];
    }
    return record.models.filter(
      (model): model is string => typeof model === "string" && model.length > 0,
    );
  } catch {
    return [];
  }
}

export function validateSettings(settings: AISettings): SettingsErrors {
  const errors: SettingsErrors = {};
  try {
    const url = new URL(settings.baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      errors.baseUrl = t("settings.invalidBase");
    }
  } catch {
    errors.baseUrl = t("settings.invalidBaseUrl");
  }
  if (settings.model.trim().length === 0) {
    errors.model = t("settings.enterModel");
  }
  return errors;
}

function isSettings(value: unknown): value is AISettings {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate.baseUrl === "string"
    && typeof candidate.apiKey === "string"
    && typeof candidate.model === "string"
    && (
      candidate.theme === "system"
      || candidate.theme === "light"
      || candidate.theme === "dark"
    );
}
