import { t } from "./i18n";
import { hasNativeTransport, nativeFetch } from "./nativeTransport";
import type { AISettings } from "./settings";

export type ChatRole = "system" | "user" | "assistant";

export interface TextPart {
  type: "text";
  text: string;
}

export interface ImagePart {
  type: "image_url";
  image_url: { url: string };
}

export interface ChatMessage {
  role: ChatRole;
  content: string | Array<TextPart | ImagePart>;
}

export class SSEParser {
  private buffer = "";
  private pendingCarriageReturn = false;

  push(chunk: string): string[] {
    let input = `${this.pendingCarriageReturn ? "\r" : ""}${chunk}`;
    this.pendingCarriageReturn = input.endsWith("\r");
    if (this.pendingCarriageReturn) {
      input = input.slice(0, -1);
    }
    this.buffer += input.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
    const events: string[] = [];

    for (;;) {
      const boundary = this.buffer.indexOf("\n\n");
      if (boundary < 0) {
        return events;
      }
      const frame = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      const data = frame
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart());
      if (data.length > 0) {
        events.push(data.join("\n"));
      }
    }
  }

  finish(): string[] {
    if (this.pendingCarriageReturn) {
      this.buffer += "\n";
      this.pendingCarriageReturn = false;
    }
    return this.buffer.trim().length === 0 ? [] : this.push("\n\n");
  }
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

export async function streamChat(
  settings: AISettings,
  messages: ChatMessage[],
  signal: AbortSignal,
  onDelta: (delta: string) => void,
): Promise<void> {
  requireSettings(settings);
  const response = await compatibleFetch(
    `${normalizeBaseUrl(settings.baseUrl)}/chat/completions`,
    {
      method: "POST",
      headers: requestHeaders(settings),
      body: JSON.stringify({
        model: settings.model,
        messages,
        stream: true,
      }),
      signal,
    },
    signal,
  );
  await requireOK(response, settings.apiKey);

  const reader = response.body?.getReader();
  if (reader === undefined) {
    throw new Error(t("ai.noStream"));
  }

  const decoder = new TextDecoder();
  const parser = new SSEParser();
  let done = false;

  while (!done) {
    const result = await reader.read();
    const frames = parser.push(decoder.decode(result.value, { stream: !result.done }));
    for (const frame of frames) {
      if (frame === "[DONE]") {
        done = true;
        break;
      }
      onDelta(readDelta(frame));
    }
    if (result.done) {
      for (const frame of parser.finish()) {
        if (frame !== "[DONE]") {
          onDelta(readDelta(frame));
        }
      }
      break;
    }
  }
  if (done) {
    await reader.cancel();
  }
}

export async function fetchModels(
  settings: AISettings,
  signal: AbortSignal,
  onContextWindows?: (windows: Record<string, number>) => void,
): Promise<string[]> {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (baseUrl.length === 0) {
    throw new Error(t("ai.enterBase"));
  }
  const response = await compatibleFetch(
    `${baseUrl}/models`,
    {
      method: "GET",
      headers: requestHeaders(settings),
      signal,
    },
    signal,
  );
  await requireOK(response, settings.apiKey);
  const value: unknown = await response.json();
  if (!isRecord(value) || !Array.isArray(value.data)) {
    throw new Error(t("ai.modelsUnsupported"));
  }
  const windows = new Map<string, number>();
  for (const model of value.data.filter(isRecord)) {
    const capacity = model.context_length ?? model.context_window;
    if (typeof model.id === "string" && typeof capacity === "number"
      && Number.isSafeInteger(capacity) && capacity > 0) {
      windows.set(model.id, capacity);
    }
  }
  onContextWindows?.(Object.fromEntries(windows));
  return [...new Set(
    value.data
      .filter(isRecord)
      .map((model) => model.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  )].sort((left, right) => left.localeCompare(right));
}

async function compatibleFetch(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (signal.aborted || !hasNativeTransport()) {
      throw error;
    }
    return nativeFetch(url, init, signal);
  }
}

function requestHeaders(settings: AISettings): Headers {
  const headers = new Headers({ "content-type": "application/json" });
  if (settings.apiKey.length > 0) {
    headers.set("authorization", `Bearer ${settings.apiKey}`);
  }
  return headers;
}

function requireSettings(settings: AISettings): void {
  if (normalizeBaseUrl(settings.baseUrl).length === 0) {
    throw new Error(t("ai.enterBaseSettings"));
  }
  if (settings.model.trim().length === 0) {
    throw new Error(t("ai.enterModelSettings"));
  }
}

async function requireOK(response: Response, apiKey: string): Promise<void> {
  if (response.ok) {
    return;
  }
  const body = (await response.text()).slice(0, 16_384);
  let message = body || `Request failed with HTTP ${response.status}.`;
  try {
    const value: unknown = JSON.parse(body);
    if (isRecord(value) && isRecord(value.error) && typeof value.error.message === "string") {
      message = value.error.message;
    }
  } catch {
    // Plain-text errors already have the most useful message.
  }
  if (apiKey.length > 0) {
    message = message.replaceAll(apiKey, "••••");
  }
  throw new Error(message);
}

function readDelta(frame: string): string {
  let value: unknown;
  try {
    value = JSON.parse(frame);
  } catch {
    throw new Error(t("ai.malformed"));
  }
  if (!isRecord(value)) {
    throw new Error(t("ai.malformed"));
  }
  if (isRecord(value.error)) {
    throw new Error(
      typeof value.error.message === "string"
        ? value.error.message
        : t("ai.modelError"),
    );
  }
  const choices = value.choices;
  if (!Array.isArray(choices) || !isRecord(choices[0])) {
    return "";
  }
  const choice = choices[0];
  if (isRecord(choice.delta) && typeof choice.delta.content === "string") {
    return choice.delta.content;
  }
  return typeof choice.text === "string" ? choice.text : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
