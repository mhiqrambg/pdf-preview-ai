export interface DocumentStore<T extends { id: string }> {
  read(): T[];
  upsert(item: T): void;
  remove(id: string): void;
}

export function createDocumentStore<T extends { id: string }>(
  collection: "annotations" | "notes",
  documentKey: string,
  isItem: (value: unknown) => value is T,
  storage?: Pick<Storage, "getItem" | "setItem">,
): DocumentStore<T> {
  if (!/^[a-f0-9]{64}$/.test(documentKey)) {
    throw new Error("Invalid document key");
  }
  const key = `pdf-preview:${collection}:v1:${documentKey}`;
  const backend = () => storage ?? window.localStorage;
  // shortcut: web storage shares its quota with chat; move to app support storage if annotation sets outgrow it.
  function read(): T[] {
    const raw = backend().getItem(key);
    if (raw === null) {
      return [];
    }
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || !value.every(isItem)) {
      throw new Error("Invalid document records");
    }
    return value;
  }
  return {
    read,
    upsert(item) {
      if (!isItem(item)) {
        throw new Error("Invalid document record");
      }
      const items = read();
      const index = items.findIndex(({ id }) => id === item.id);
      if (index < 0) {
        items.push(item);
      } else {
        items[index] = item;
      }
      backend().setItem(key, JSON.stringify(items));
    },
    remove(id) {
      backend().setItem(key, JSON.stringify(read().filter((item) => item.id !== id)));
    },
  };
}

export function newDocumentItemId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0")).join("");
}
