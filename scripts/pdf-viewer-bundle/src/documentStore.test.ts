// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createDocumentStore } from "./documentStore";

type Item = { id: string; text: string };
const digest = "a".repeat(64);
const otherDigest = "b".repeat(64);
const item = { id: "1", text: "A note on this PDF" };

function isItem(value: unknown): value is Item {
  return typeof value === "object" && value !== null &&
    "id" in value && typeof value.id === "string" &&
    "text" in value && typeof value.text === "string";
}

beforeEach(() => localStorage.clear());

describe("document storage", () => {
  it("isolates collections and same-named documents with different bytes", () => {
    createDocumentStore("notes", digest, isItem).upsert(item);
    expect(createDocumentStore("notes", digest, isItem).read()).toEqual([item]);
    expect(createDocumentStore("notes", otherDigest, isItem).read()).toEqual([]);
    expect(createDocumentStore("annotations", digest, isItem).read()).toEqual([]);
  });

  it("merges independent edits to the same document instead of clobbering records", () => {
    const first = createDocumentStore("notes", digest, isItem);
    const second = createDocumentStore("notes", digest, isItem);
    first.upsert(item);
    second.upsert({ id: "2", text: "From another tab" });
    first.remove("1");
    expect(second.read()).toEqual([{ id: "2", text: "From another tab" }]);
  });

  it("does not overwrite corrupted stored records", () => {
    const store = createDocumentStore("notes", digest, isItem);
    store.upsert(item);
    const key = localStorage.key(0)!;
    localStorage.setItem(key, '[{"id":"1","text":42}]');
    expect(() => store.upsert(item)).toThrow();
    expect(localStorage.getItem(key)).toBe('[{"id":"1","text":42}]');
  });

  it("reports a failed write without mutating existing records", () => {
    const store = createDocumentStore("notes", digest, isItem);
    store.upsert(item);
    const full = createDocumentStore("notes", digest, isItem, {
      getItem: (key) => localStorage.getItem(key),
      setItem: () => { throw new DOMException("Storage is full", "QuotaExceededError"); },
    });
    expect(() => full.upsert({ id: "2", text: "DRAFT" })).toThrow("Storage is full");
    expect(store.read()).toEqual([item]);
  });
});
