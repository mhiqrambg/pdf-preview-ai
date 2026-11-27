import type { KeyValueStorage } from "./settings";

export const CHAT_HISTORY_STORAGE_KEY = "pdf-preview.chat-history.v1";
export const MAX_ENTRIES_PER_CHAT = 50;
export const MAX_SESSIONS_PER_DOCUMENT = 10;
export const MAX_SAVED_CHATS = 20;
const MAX_TITLE_CHARS = 48;

export type AttachmentPrefix = "sharing" | "imageFrom" | "pdfExcerpt";

// Text-only by design: images are never written to history storage.
export interface ChatAttachment {
  fileName: string | null;
  prefix: AttachmentPrefix;
  quote: string | null;
  image: boolean;
}

export interface ChatEntry {
  question: string;
  answer: string;
  attachments?: ChatAttachment[];
}

export interface ChatSession {
  id: string;
  createdAt: number;
  updatedAt: number;
  title: string;
  entries: ChatEntry[];
}

interface StoredDocument {
  sessions: ChatSession[];
}

type ChatHistory = Record<string, StoredDocument>;

function readAttachment(value: unknown): ChatAttachment | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const fileName = typeof raw.fileName === "string" && raw.fileName.length > 0
    ? raw.fileName
    : null;
  const quote = typeof raw.quote === "string" && raw.quote.length > 0 ? raw.quote : null;
  if (fileName === null && quote === null) {
    return undefined;
  }
  return {
    fileName,
    prefix: raw.prefix === "imageFrom" || raw.prefix === "pdfExcerpt"
      ? raw.prefix
      : "sharing",
    quote,
    image: raw.image === true,
  };
}

export function attachmentForHistory(attachment: ChatAttachment): ChatAttachment {
  return {
    fileName: attachment.fileName,
    prefix: attachment.prefix,
    quote: attachment.quote,
    image: attachment.image,
  };
}

export function makeEntry(
  question: string,
  answer: string,
  attachments: ChatAttachment[] = [],
): ChatEntry {
  const entry: ChatEntry = { question, answer };
  return attachments.length === 0
    ? entry
    : { ...entry, attachments: attachments.map(attachmentForHistory) };
}

function normalizeEntry(value: unknown): ChatEntry | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const entry = value as Record<string, unknown>;
  if (typeof entry.question !== "string" || typeof entry.answer !== "string") {
    return null;
  }
  const candidates = Array.isArray(entry.attachments)
    ? entry.attachments
    : entry.attachment === undefined ? [] : [entry.attachment];
  const attachments = candidates
    .map(readAttachment)
    .filter((attachment): attachment is ChatAttachment => attachment !== undefined);
  return makeEntry(entry.question, entry.answer, attachments);
}

function readEntries(value: unknown): ChatEntry[] {
  return Array.isArray(value)
    ? value.map(normalizeEntry).filter((entry): entry is ChatEntry => entry !== null)
    : [];
}

function isSession(value: unknown): value is ChatSession {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const session = value as Record<string, unknown>;
  return typeof session.id === "string"
    && Array.isArray(session.entries)
    && session.entries.length > 0;
}

function readSessions(value: unknown): ChatSession[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const candidate = value as Record<string, unknown>;
  const updatedAt = typeof candidate.updatedAt === "number" ? candidate.updatedAt : 0;
  // Format before sessions: one chat per document, entries at the top level.
  if (Array.isArray(candidate.entries) && !Array.isArray(candidate.sessions)) {
    const entries = readEntries(candidate.entries);
    return entries.length === 0
      ? []
      : [{
        id: "legacy",
        createdAt: updatedAt,
        updatedAt,
        title: sessionTitle(entries[0]?.question ?? ""),
        entries,
      }];
  }
  if (!Array.isArray(candidate.sessions)) {
    return [];
  }
  return candidate.sessions.filter(isSession).map((session) => ({
    id: session.id,
    createdAt: typeof session.createdAt === "number" ? session.createdAt : session.updatedAt,
    updatedAt: typeof session.updatedAt === "number" ? session.updatedAt : 0,
    title: typeof session.title === "string" && session.title.length > 0
      ? session.title
      : sessionTitle(session.entries[0]?.question ?? ""),
    entries: readEntries(session.entries),
  })).filter((session) => session.entries.length > 0);
}

export function sessionTitle(question: string): string {
  const singleLine = question.replace(/\s+/g, " ").trim();
  return singleLine.length > MAX_TITLE_CHARS
    ? `${singleLine.slice(0, MAX_TITLE_CHARS).trimEnd()}…`
    : singleLine;
}

function readHistory(storage: KeyValueStorage): ChatHistory {
  const raw = storage.getItem(CHAT_HISTORY_STORAGE_KEY);
  if (raw === null) {
    return {};
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) {
      return {};
    }
    const history: ChatHistory = {};
    for (const [name, document] of Object.entries(value as Record<string, unknown>)) {
      const sessions = readSessions(document);
      if (sessions.length > 0) {
        history[name] = { sessions };
      }
    }
    return history;
  } catch {
    return {};
  }
}

function writeHistory(storage: KeyValueStorage, history: ChatHistory): boolean {
  for (const document of Object.values(history)) {
    document.sessions = document.sessions
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, MAX_SESSIONS_PER_DOCUMENT);
  }
  const names = Object.keys(history);
  if (names.length > MAX_SAVED_CHATS) {
    names
      .sort((left, right) => lastUpdated(history[right]?.sessions ?? [])
        - lastUpdated(history[left]?.sessions ?? []))
      .slice(MAX_SAVED_CHATS)
      .forEach((name) => delete history[name]);
  }
  try {
    storage.setItem(CHAT_HISTORY_STORAGE_KEY, JSON.stringify(history));
    return true;
  } catch {
    // Quota errors must not break the conversation.
    return false;
  }
}

function lastUpdated(sessions: ChatSession[]): number {
  return sessions.reduce((newest, session) => Math.max(newest, session.updatedAt), 0);
}

export function createSessionId(now: number = Date.now()): string {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadSessions(
  name: string,
  storage: KeyValueStorage = window.localStorage,
): ChatSession[] {
  return [...(readHistory(storage)[name]?.sessions ?? [])]
    .sort((left, right) => right.updatedAt - left.updatedAt);
}

export function loadChat(
  name: string,
  sessionId: string | null = null,
  storage: KeyValueStorage = window.localStorage,
): ChatEntry[] {
  const sessions = loadSessions(name, storage);
  const session = sessionId === null
    ? sessions[0]
    : sessions.find((candidate) => candidate.id === sessionId);
  return session?.entries ?? [];
}

export function appendEntry(
  name: string,
  sessionId: string | null,
  question: string,
  answer: string,
  storage: KeyValueStorage = window.localStorage,
  now: number = Date.now(),
  attachments: ChatAttachment[] = [],
): string {
  if (name.length === 0 || answer.trim().length === 0) {
    return sessionId ?? "";
  }
  const history = readHistory(storage);
  const document = history[name] ?? { sessions: [] };
  const existing = sessionId === null
    ? undefined
    : document.sessions.find((session) => session.id === sessionId);
  // A new chat reserves its id before the first answer so a reply still lands
  // in the right session after the user switches away.
  const id = existing?.id ?? sessionId ?? createSessionId(now);
  const session: ChatSession = existing === undefined
    ? { id, createdAt: now, updatedAt: now, title: sessionTitle(question), entries: [] }
    : existing;
  session.entries = [...session.entries, makeEntry(question, answer, attachments)]
    .slice(-MAX_ENTRIES_PER_CHAT);
  session.updatedAt = now;
  document.sessions = [session, ...document.sessions.filter((candidate) => candidate.id !== id)];
  history[name] = document;
  writeHistory(storage, history);
  return id;
}

export function clearSession(
  name: string,
  sessionId: string,
  storage: KeyValueStorage = window.localStorage,
): void {
  const history = readHistory(storage);
  const document = history[name];
  if (document === undefined) {
    return;
  }
  document.sessions = document.sessions.filter((session) => session.id !== sessionId);
  if (document.sessions.length === 0) {
    delete history[name];
  }
  writeHistory(storage, history);
}

export function truncateChat(
  name: string,
  sessionId: string,
  entryIndex: number,
  expectedEntries: ChatEntry[],
  storage: KeyValueStorage = window.localStorage,
): boolean {
  try {
    const history = readHistory(storage);
    const document = history[name];
    const session = document?.sessions.find((candidate) => candidate.id === sessionId);
    if (document === undefined || session === undefined
      || !Number.isInteger(entryIndex) || entryIndex < 0 || entryIndex >= session.entries.length
      || JSON.stringify(session.entries) !== JSON.stringify(expectedEntries)) {
      return false;
    }
    session.entries = session.entries.slice(0, entryIndex);
    session.updatedAt = Date.now();
    if (session.entries.length === 0) {
      document.sessions = document.sessions.filter((candidate) => candidate.id !== sessionId);
      if (document.sessions.length === 0) {
        delete history[name];
      }
    }
    return writeHistory(storage, history);
  } catch {
    return false;
  }
}

export function clearChat(
  name: string,
  storage: KeyValueStorage = window.localStorage,
): void {
  const history = readHistory(storage);
  if (!(name in history)) {
    return;
  }
  delete history[name];
  writeHistory(storage, history);
}

export interface SavedChatSummary {
  name: string;
  entries: number;
  updatedAt: number;
}

export function listChats(
  storage: KeyValueStorage = window.localStorage,
): SavedChatSummary[] {
  return Object.entries(readHistory(storage))
    .map(([name, document]) => ({
      name,
      entries: document.sessions.reduce((total, session) => total + session.entries.length, 0),
      updatedAt: lastUpdated(document.sessions),
    }))
    .sort((left, right) => right.updatedAt - left.updatedAt);
}

export function historySize(
  storage: KeyValueStorage = window.localStorage,
): number {
  return new TextEncoder().encode(
    storage.getItem(CHAT_HISTORY_STORAGE_KEY) ?? "",
  ).length;
}

export function clearAllChats(storage: KeyValueStorage = window.localStorage): void {
  if (storage.getItem(CHAT_HISTORY_STORAGE_KEY) === null) {
    return;
  }
  try {
    storage.setItem(CHAT_HISTORY_STORAGE_KEY, "{}");
  } catch {
    // Quota errors must not break the settings dialog.
  }
}
