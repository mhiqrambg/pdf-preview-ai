import { newDocumentItemId } from "./documentStore";

export interface LibraryEntry {
  digest: string;
  name: string;
  /** Renamed display name; empty when the file name is used. */
  title: string;
  pages: number;
  progress: number;
  lastOpened: number;
  favorite: boolean;
  /** Collection id, or empty when the document sits at the top level. */
  collection: string;
}

export interface LibraryCollection {
  id: string;
  name: string;
}

export interface LibraryData {
  entries: LibraryEntry[];
  collections: LibraryCollection[];
}

export type LibraryStorage = Pick<Storage, "getItem" | "setItem">;

export const LIBRARY_STORAGE_KEY = "pdf-preview.library.v1";

const EMPTY: LibraryData = { entries: [], collections: [] };

export function loadLibrary(storage: LibraryStorage = window.localStorage): LibraryData {
  const raw = storage.getItem(LIBRARY_STORAGE_KEY);
  if (raw === null) {
    return { entries: [], collections: [] };
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (!isLibraryData(value)) {
      return { entries: [], collections: [] };
    }
    return { entries: value.entries, collections: value.collections };
  } catch {
    return { entries: [], collections: [] };
  }
}

export function saveLibrary(data: LibraryData, storage: LibraryStorage = window.localStorage): void {
  storage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(data));
}

/** Records an open, or re-open, document without touching its collections. */
export function recordDocument(
  data: LibraryData,
  document: { digest: string; name: string; pages: number; progress: number },
): LibraryData {
  const existing = data.entries.find((entry) => entry.digest === document.digest);
  const entry: LibraryEntry = {
    digest: document.digest,
    name: document.name,
    title: existing?.title ?? "",
    pages: document.pages,
    progress: document.progress,
    lastOpened: Date.now(),
    favorite: existing?.favorite ?? false,
    collection: existing?.collection ?? "",
  };
  return {
    ...data,
    entries: [...data.entries.filter((item) => item.digest !== document.digest), entry],
  };
}

export function updateEntry(
  data: LibraryData,
  digest: string,
  patch: Partial<Omit<LibraryEntry, "digest">>,
): LibraryData {
  return {
    ...data,
    entries: data.entries.map((entry) => (entry.digest === digest ? { ...entry, ...patch } : entry)),
  };
}

export function removeEntry(data: LibraryData, digest: string): LibraryData {
  return { ...data, entries: data.entries.filter((entry) => entry.digest !== digest) };
}

export function addCollection(data: LibraryData, name: string): { data: LibraryData; id: string } {
  const id = newDocumentItemId();
  return {
    id,
    data: { ...data, collections: [...data.collections, { id, name }] },
  };
}

export function renameCollection(data: LibraryData, id: string, name: string): LibraryData {
  return {
    ...data,
    collections: data.collections.map((collection) =>
      collection.id === id ? { ...collection, name } : collection),
  };
}

/** Removes a collection; its documents stay in the library, unfiled. */
export function removeCollection(data: LibraryData, id: string): LibraryData {
  return {
    entries: data.entries.map((entry) => (entry.collection === id ? { ...entry, collection: "" } : entry)),
    collections: data.collections.filter((collection) => collection.id !== id),
  };
}

export function displayName(entry: LibraryEntry): string {
  return entry.title.trim().length > 0 ? entry.title : entry.name.replace(/\.pdf$/i, "");
}

export function isLibraryEntry(value: unknown): value is LibraryEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return typeof entry.digest === "string"
    && /^[a-f0-9]{64}$/.test(entry.digest)
    && typeof entry.name === "string"
    && typeof entry.title === "string"
    && typeof entry.pages === "number"
    && typeof entry.progress === "number"
    && typeof entry.lastOpened === "number"
    && typeof entry.favorite === "boolean"
    && typeof entry.collection === "string";
}

function isCollection(value: unknown): value is LibraryCollection {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const collection = value as Record<string, unknown>;
  return typeof collection.id === "string"
    && typeof collection.name === "string";
}

function isLibraryData(value: unknown): value is LibraryData {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const data = value as Record<string, unknown>;
  return Array.isArray(data.entries)
    && data.entries.every(isLibraryEntry)
    && Array.isArray(data.collections)
    && data.collections.every(isCollection);
}

export { EMPTY as EMPTY_LIBRARY };
