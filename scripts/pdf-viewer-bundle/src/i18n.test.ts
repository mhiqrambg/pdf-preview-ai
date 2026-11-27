import { describe, expect, it } from "vitest";
import { resolveLanguage, setLanguage, t } from "./i18n";

describe("i18n", () => {
  it("resolves explicit preferences and falls back to the system language", () => {
    expect(resolveLanguage("en")).toBe("en");
    expect(resolveLanguage("id")).toBe("id");
    expect(["en", "id"]).toContain(resolveLanguage("system"));
  });

  it("translates the same key in both languages", () => {
    setLanguage("en");
    expect(t("chat.send")).toBe("Send");
    setLanguage("id");
    expect(t("chat.send")).toBe("Kirim");
    expect(t("settings.language")).toBe("Bahasa");
    setLanguage("en");
  });
});
