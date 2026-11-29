import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  FETCHED_MODELS_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  loadFetchedModels,
  loadSettings,
  saveFetchedModels,
  saveSettings,
  validateSettings,
  type KeyValueStorage,
} from "./settings";

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("settings persistence", () => {
  it("returns defaults when no settings exist", () => {
    expect(loadSettings(new MemoryStorage())).toEqual(DEFAULT_SETTINGS);
  });

  it("recovers from malformed storage", () => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, "{broken");

    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it("saves and loads all supported fields", () => {
    const storage = new MemoryStorage();
    const settings = {
      ...DEFAULT_SETTINGS,
      baseUrl: "https://example.test/v1",
      apiKey: "key",
      model: "model",
      theme: "dark" as const,
      language: "en" as const,
    };

    saveSettings(settings, storage);

    expect(loadSettings(storage)).toEqual(settings);
  });

  it("keeps settings saved before the language existed", () => {
    const storage = new MemoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
      baseUrl: "https://example.test/v1",
      apiKey: "key",
      model: "model",
      systemPrompt: "Be concise.",
      theme: "light",
    }));

    expect(loadSettings(storage)).toMatchObject({ model: "model", language: "system" });
  });

  it("requires a valid HTTP base URL and a model", () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, baseUrl: "file:///tmp", model: "" })).toEqual({
      baseUrl: "Use an http:// or https:// Base URL.",
      model: "Enter a model.",
    });
    expect(
      validateSettings({
        ...DEFAULT_SETTINGS,
        baseUrl: "https://example.test/v1",
        model: "model",
      }),
    ).toEqual({});
  });
});

describe("fetched model cache", () => {
  it("round-trips the models for the same base URL", () => {
    const storage = new MemoryStorage();
    saveFetchedModels("http://localhost:11434/v1", ["a", "b"], storage);
    expect(loadFetchedModels("http://localhost:11434/v1", storage)).toEqual(["a", "b"]);
    expect(loadFetchedModels("http://localhost:11434/v1/", storage)).toEqual(["a", "b"]);
  });

  it("ignores models fetched from another server or broken data", () => {
    const storage = new MemoryStorage();
    saveFetchedModels("http://one/v1", ["a"], storage);
    expect(loadFetchedModels("http://two/v1", storage)).toEqual([]);

    storage.setItem(FETCHED_MODELS_STORAGE_KEY, "{oops");
    expect(loadFetchedModels("http://one/v1", storage)).toEqual([]);
    expect(loadFetchedModels("http://one/v1", new MemoryStorage())).toEqual([]);
  });
});
