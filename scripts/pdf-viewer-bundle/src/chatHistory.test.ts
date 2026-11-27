import { describe, expect, it } from "vitest";
import {
  CHAT_HISTORY_STORAGE_KEY,
  MAX_SAVED_CHATS,
  MAX_ENTRIES_PER_CHAT,
  MAX_SESSIONS_PER_DOCUMENT,
  appendEntry,
  clearAllChats,
  clearChat,
  clearSession,
  historySize,
  listChats,
  loadChat,
  loadSessions,
  sessionTitle,
  truncateChat,
} from "./chatHistory";
import type { KeyValueStorage } from "./settings";

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("chat history", () => {
  it("reverts the selected exchange and later exchanges in only that session", () => {
    const storage = new MemoryStorage();
    appendEntry("Paper.pdf", "a", "Keep", "Keep answer", storage, 1);
    appendEntry("Paper.pdf", "a", "Same question", "Remove answer", storage, 2);
    appendEntry("Paper.pdf", "a", "Same question", "Later answer", storage, 3);
    appendEntry("Paper.pdf", "b", "2+5?", "7", storage, 4);
    appendEntry("Other.pdf", "c", "Other", "Untouched", storage, 5);
    const expected = loadChat("Paper.pdf", "a", storage);
    expect(truncateChat("Paper.pdf", "a", 1, expected, storage)).toBe(true);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual(expected.slice(0, 1));
    expect(loadChat("Paper.pdf", "b", storage)).toEqual([{ question: "2+5?", answer: "7" }]);
    expect(loadChat("Other.pdf", "c", storage)).toHaveLength(1);
    appendEntry("Paper.pdf", "a", "Replacement", "New answer", storage);
    expect(loadChat("Paper.pdf", "a", storage).map((entry) => entry.question))
      .toEqual(["Keep", "Replacement"]);
  });

  it("can revert the last exchange and then the first exchange", () => {
    const storage = new MemoryStorage();
    appendEntry("Paper.pdf", "a", "First", "A", storage, 1);
    appendEntry("Paper.pdf", "a", "Second", "B", storage, 2);
    expect(truncateChat("Paper.pdf", "a", 1, loadChat("Paper.pdf", "a", storage), storage)).toBe(true);
    expect(loadChat("Paper.pdf", "a", storage)).toHaveLength(1);
    expect(truncateChat("Paper.pdf", "a", 0, loadChat("Paper.pdf", "a", storage), storage)).toBe(true);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual([]);
    expect(loadSessions("Paper.pdf", storage)).toEqual([]);
  });

  it("rejects stale history or invalid targets without changing storage", () => {
    const storage = new MemoryStorage();
    appendEntry("Paper.pdf", "a", "First", "A", storage, 1);
    const old = loadChat("Paper.pdf", "a", storage);
    appendEntry("Paper.pdf", "a", "Second", "B", storage, 2);
    const before = storage.getItem(CHAT_HISTORY_STORAGE_KEY);
    expect(truncateChat("Paper.pdf", "a", 0, old, storage)).toBe(false);
    for (const index of [-1, 2, 0.5, NaN]) {
      expect(truncateChat("Paper.pdf", "a", index, loadChat("Paper.pdf", "a", storage), storage)).toBe(false);
    }
    expect(truncateChat("Paper.pdf", "missing", 0, [], storage)).toBe(false);
    expect(storage.getItem(CHAT_HISTORY_STORAGE_KEY)).toBe(before);
  });

  it("reports a failed revert write and leaves saved messages unchanged", () => {
    const storage = new MemoryStorage();
    appendEntry("Paper.pdf", "a", "First", "A", storage, 1);
    const expected = loadChat("Paper.pdf", "a", storage);
    const unavailable: KeyValueStorage = {
      getItem: (key) => storage.getItem(key),
      setItem: () => { throw new Error("storage unavailable"); },
    };
    expect(truncateChat("Paper.pdf", "a", 0, expected, unavailable)).toBe(false);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual(expected);
  });

  it("targets the retained saved exchange after the history limit is reached", () => {
    const storage = new MemoryStorage();
    for (let index = 0; index < MAX_ENTRIES_PER_CHAT + 2; index += 1) {
      appendEntry("Paper.pdf", "a", "Duplicate", `Answer ${index}`, storage, index);
    }
    const entries = loadChat("Paper.pdf", "a", storage);
    expect(entries[0]?.answer).toBe("Answer 2");
    expect(truncateChat("Paper.pdf", "a", 1, entries, storage)).toBe(true);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual([entries[0]]);
  });

  it("appends exchanges for one session in order", () => {
    const storage = new MemoryStorage();
    const id = appendEntry("Paper.pdf", null, "First?", "First answer", storage, 1);
    appendEntry("Paper.pdf", id, "Second?", "Second answer", storage, 2);
    expect(loadChat("Paper.pdf", id, storage)).toEqual([
      { question: "First?", answer: "First answer" },
      { question: "Second?", answer: "Second answer" },
    ]);
    expect(loadChat("Other.pdf", null, storage)).toEqual([]);
  });

  it("keeps a reserved session id for the first answer", () => {
    const storage = new MemoryStorage();
    const id = appendEntry("Paper.pdf", "reserved", "Q", "A", storage, 1);
    expect(id).toBe("reserved");
    expect(loadSessions("Paper.pdf", storage)[0]?.id).toBe("reserved");
    expect(loadChat("Paper.pdf", "reserved", storage)).toHaveLength(1);
  });

  it("keeps sessions per document and lists the newest first", () => {
    const storage = new MemoryStorage();
    const older = appendEntry("Paper.pdf", null, "Older question", "A", storage, 10);
    const newer = appendEntry("Paper.pdf", null, "Newer question", "B", storage, 20);
    expect(loadSessions("Paper.pdf", storage).map((session) => session.id)).toEqual([
      newer,
      older,
    ]);
    expect(loadChat("Paper.pdf", null, storage)).toEqual([
      { question: "Newer question", answer: "B" },
    ]);
    expect(loadSessions("Paper.pdf", storage)[0]?.title).toBe("Newer question");
  });

  it("caps sessions per document and documents overall", () => {
    const storage = new MemoryStorage();
    for (let index = 0; index < MAX_SESSIONS_PER_DOCUMENT + 2; index += 1) {
      appendEntry("Paper.pdf", null, `Q${index}`, "A", storage, index);
    }
    expect(loadSessions("Paper.pdf", storage)).toHaveLength(MAX_SESSIONS_PER_DOCUMENT);
    expect(loadSessions("Paper.pdf", storage)[0]?.title).toBe(
      `Q${MAX_SESSIONS_PER_DOCUMENT + 1}`,
    );

    for (let index = 0; index < MAX_SAVED_CHATS + 2; index += 1) {
      appendEntry(`doc-${index}.pdf`, null, "Q", "A", storage, 100 + index);
    }
    expect(listChats(storage)).toHaveLength(MAX_SAVED_CHATS);
    expect(loadChat("doc-0.pdf", null, storage)).toEqual([]);
  });

  it("deletes one session or the whole document", () => {
    const storage = new MemoryStorage();
    const first = appendEntry("Paper.pdf", null, "Q1", "A1", storage, 1);
    const second = appendEntry("Paper.pdf", null, "Q2", "A2", storage, 2);

    clearSession("Paper.pdf", second, storage);
    expect(loadChat("Paper.pdf", second, storage)).toEqual([]);
    expect(loadChat("Paper.pdf", first, storage)).toHaveLength(1);

    clearChat("Paper.pdf", storage);
    expect(loadChat("Paper.pdf", first, storage)).toEqual([]);
    expect(listChats(storage)).toEqual([]);
  });

  it("ignore an empty answer or broken storage", () => {
    const storage = new MemoryStorage();
    appendEntry("Paper.pdf", null, "Q", "   ", storage);
    expect(loadChat("Paper.pdf", null, storage)).toEqual([]);

    storage.setItem(CHAT_HISTORY_STORAGE_KEY, "{broken");
    expect(loadChat("Paper.pdf", null, storage)).toEqual([]);

    const id = appendEntry("Paper.pdf", null, "Q", "A", storage);
    expect(loadChat("Paper.pdf", id, storage)).toEqual([{ question: "Q", answer: "A" }]);
  });

  it("migrates the older one-chat-per-document format", () => {
    const storage = new MemoryStorage();
    storage.setItem(CHAT_HISTORY_STORAGE_KEY, JSON.stringify({
      "Paper.pdf": {
        updatedAt: 7,
        entries: [{ question: "Old question", answer: "Old answer" }],
      },
    }));
    const sessions = loadSessions("Paper.pdf", storage);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.title).toBe("Old question");
    expect(loadChat("Paper.pdf", null, storage)).toEqual([
      { question: "Old question", answer: "Old answer" },
    ]);
  });

  it("lists saved documents newest first and reports their size", () => {
    const storage = new MemoryStorage();
    expect(listChats(storage)).toEqual([]);
    expect(historySize(storage)).toBe(0);

    appendEntry("Older.pdf", null, "Q1", "A1", storage, 10);
    appendEntry("Newer.pdf", null, "Q2", "A2", storage, 20);
    appendEntry("Newer.pdf", null, "Q3", "A3", storage, 30);
    const chats = listChats(storage);
    expect(chats.map((chat) => [chat.name, chat.entries])).toEqual([
      ["Newer.pdf", 2],
      ["Older.pdf", 1],
    ]);
    expect(historySize(storage)).toBeGreaterThan(0);
  });

  it("clears every saved document", () => {
    const storage = new MemoryStorage();
    appendEntry("A.pdf", null, "Q", "A", storage);
    appendEntry("B.pdf", null, "Q", "A", storage);
    clearAllChats(storage);
    expect(listChats(storage)).toEqual([]);
    expect(historySize(storage)).toBe(2);
    expect(() => clearAllChats(storage)).not.toThrow();
  });

  it("keeps a session title short and on one line", () => {
    expect(sessionTitle("  one\n two  ")).toBe("one two");
    expect(sessionTitle("x".repeat(80))).toHaveLength(49);
  });

  it("stores the sent attachment text and drops image bytes", () => {
    const storage = new MemoryStorage();
    appendEntry("Paper.pdf", "a", "What is this?", "An answer", storage, 1, [{
      fileName: "Paper.pdf",
      prefix: "sharing",
      quote: "Selected passage",
      image: false,
    }]);
    const liveImage = {
      fileName: "Scan.pdf",
      prefix: "pdfExcerpt" as const,
      quote: null,
      image: true,
      imageUrl: "data:image/jpeg;base64,AAAA",
    };
    appendEntry("Paper.pdf", "a", "And this?", "Another answer", storage, 2, [liveImage]);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual([
      {
        question: "What is this?",
        answer: "An answer",
        attachments: [{
          fileName: "Paper.pdf",
          prefix: "sharing",
          quote: "Selected passage",
          image: false,
        }],
      },
      {
        question: "And this?",
        answer: "Another answer",
        attachments: [{
          fileName: "Scan.pdf",
          prefix: "pdfExcerpt",
          quote: null,
          image: true,
        }],
      },
    ]);
    expect(storage.getItem(CHAT_HISTORY_STORAGE_KEY)).not.toContain("imageUrl");
  });

  it("reads an older single-attachment entry as an attachments list", () => {
    const storage = new MemoryStorage();
    storage.setItem(CHAT_HISTORY_STORAGE_KEY, JSON.stringify({
      "Paper.pdf": {
        sessions: [{
          id: "a",
          createdAt: 1,
          updatedAt: 1,
          title: "Q",
          entries: [{
            question: "Q",
            answer: "A",
            attachment: {
              fileName: "Paper.pdf",
              prefix: "sharing",
              quote: "Old quote",
              image: false,
            },
          }],
        }],
      },
    }));
    expect(loadChat("Paper.pdf", "a", storage)).toEqual([{
      question: "Q",
      answer: "A",
      attachments: [{
        fileName: "Paper.pdf",
        prefix: "sharing",
        quote: "Old quote",
        image: false,
      }],
    }]);
  });

  it("drops an attachment that has neither a file nor a quote", () => {
    const storage = new MemoryStorage();
    appendEntry("Paper.pdf", "a", "Question", "Answer", storage, 1, [{
      fileName: null,
      prefix: "sharing",
      quote: null,
      image: true,
    }]);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual([{ question: "Question", answer: "Answer" }]);
  });

  it("can revert an entry that carries several attachments", () => {
    const storage = new MemoryStorage();
    const attachments = [
      { fileName: "A.pdf", prefix: "sharing" as const, quote: null, image: false },
      { fileName: "B.pdf", prefix: "sharing" as const, quote: null, image: false },
    ];
    appendEntry("Paper.pdf", "a", "Keep", "A", storage, 1, attachments);
    appendEntry("Paper.pdf", "a", "Remove", "B", storage, 2, attachments);
    const expected = loadChat("Paper.pdf", "a", storage);
    expect(expected[0]?.attachments).toHaveLength(2);
    expect(truncateChat("Paper.pdf", "a", 1, expected, storage)).toBe(true);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual(expected.slice(0, 1));
  });

  it("can revert entries that carry attachments", () => {
    const storage = new MemoryStorage();
    const attachment = {
      fileName: "Paper.pdf",
      prefix: "sharing" as const,
      quote: "Keep this passage",
      image: false,
    };
    appendEntry("Paper.pdf", "a", "Keep", "A", storage, 1, [attachment]);
    appendEntry("Paper.pdf", "a", "Remove", "B", storage, 2, [attachment]);
    const expected = loadChat("Paper.pdf", "a", storage);
    expect(truncateChat("Paper.pdf", "a", 1, expected, storage)).toBe(true);
    expect(loadChat("Paper.pdf", "a", storage)).toEqual(expected.slice(0, 1));
  });

  it("survives a storage quota error", () => {
    const storage: KeyValueStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() => appendEntry("Paper.pdf", null, "Q", "A", storage)).not.toThrow();
  });
});
