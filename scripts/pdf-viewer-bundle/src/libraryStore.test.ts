import { expect, it } from "vitest";
import {
  addCollection,
  EMPTY_LIBRARY,
  loadLibrary,
  recordDocument,
  removeCollection,
  saveLibrary,
  LIBRARY_STORAGE_KEY,
} from "./libraryStore";

function memory(): Pick<Storage, "getItem" | "setItem"> {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  };
}

const digest = "a".repeat(64);

it("round-trips entries and collections", () => {
  const storage = memory();
  const data = recordDocument(EMPTY_LIBRARY, {
    digest,
    name: "Paper.pdf",
    pages: 10,
    progress: 3,
  });
  saveLibrary(data, storage);
  expect(loadLibrary(storage)).toEqual(data);
  expect(storage.getItem(LIBRARY_STORAGE_KEY)).toContain(digest);
});

it("ignores corrupt or foreign records instead of throwing", () => {
  const storage = memory();
  storage.setItem(LIBRARY_STORAGE_KEY, "not json");
  expect(loadLibrary(storage)).toEqual(EMPTY_LIBRARY);

  storage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify({ entries: [{ digest: "nope" }], collections: [] }));
  expect(loadLibrary(storage)).toEqual(EMPTY_LIBRARY);
});

it("keeps a rename and favorite when the document is reopened", () => {
  const initial = recordDocument(EMPTY_LIBRARY, {
    digest,
    name: "Paper.pdf",
    pages: 10,
    progress: 1,
  });
  const edited = {
    entries: [{ ...initial.entries[0]!, title: "Thesis", favorite: true, collection: "c1" }],
    collections: [{ id: "c1", name: "Work" }],
  };
  const reopened = recordDocument(edited, {
    digest,
    name: "Paper.pdf",
    pages: 10,
    progress: 6,
  });
  expect(reopened.entries[0]).toMatchObject({
    title: "Thesis",
    favorite: true,
    collection: "c1",
    progress: 6,
  });
});

it("keeps documents when their collection is deleted", () => {
  const added = addCollection(EMPTY_LIBRARY, "Work");
  const data = recordDocument(added.data, { digest, name: "Paper.pdf", pages: 10, progress: 1 });
  const filed = { ...data, entries: [{ ...data.entries[0]!, collection: added.id }] };
  const next = removeCollection(filed, added.id);
  expect(next.collections).toHaveLength(0);
  expect(next.entries[0]?.collection).toBe("");
});
