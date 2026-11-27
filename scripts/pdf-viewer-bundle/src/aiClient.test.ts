import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SSEParser,
  fetchModels,
  normalizeBaseUrl,
  streamChat,
  type ChatMessage,
} from "./aiClient";
import { DEFAULT_SETTINGS, type AISettings } from "./settings";

const settings: AISettings = {
  ...DEFAULT_SETTINGS,
  baseUrl: "http://localhost:11434/v1/",
  apiKey: "secret-key",
  model: "test-model",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SSEParser", () => {
  it("parses frames split across arbitrary chunks", () => {
    const parser = new SSEParser();

    expect(parser.push('data: {"choices":[{"del')).toEqual([]);
    expect(parser.push('ta":{"content":"Hello"}}]}\n\n')).toEqual([
      '{"choices":[{"delta":{"content":"Hello"}}]}',
    ]);
  });

  it("parses multiple frames, ignores comments, and recognizes done", () => {
    const parser = new SSEParser();

    expect(parser.push(": keepalive\n\ndata: one\n\ndata: two\n\ndata: [DONE]\n\n")).toEqual([
      "one",
      "two",
      "[DONE]",
    ]);
  });

  it("handles a CRLF boundary split between chunks", () => {
    const parser = new SSEParser();

    expect(parser.push("data: one\r")).toEqual([]);
    expect(parser.push("\n\r\n")).toEqual(["one"]);
  });
});

describe("streamChat", () => {
  it("emits streamed deltas exactly once", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n'
            + 'data: {"choices":[{"delta":{"content":" there"}}]}\n\n'
            + "data: [DONE]\n\n",
          { status: 200 },
        ),
      ),
    );
    const deltas: string[] = [];
    const messages: ChatMessage[] = [{ role: "user", content: "Hello" }];

    await streamChat(settings, messages, new AbortController().signal, (delta) => {
      deltas.push(delta);
    });

    expect(deltas).toEqual(["Hi", " there"]);
  });

  it("reports structured API errors without exposing the API key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: "Rejected secret-key" } }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(
      streamChat(settings, [], new AbortController().signal, () => {}),
    ).rejects.toThrow("Rejected ••••");
  });
});

describe("OpenAI-compatible URLs and models", () => {
  it("normalizes trailing slashes without changing the path", () => {
    expect(normalizeBaseUrl("http://localhost:11434/v1///")).toBe(
      "http://localhost:11434/v1",
    );
  });

  it("sorts and deduplicates standard model responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          data: [{ id: "zeta" }, { id: "alpha" }, { id: "zeta" }, { nope: true }],
        }),
      ),
    );

    await expect(
      fetchModels(settings, new AbortController().signal),
    ).resolves.toEqual(["alpha", "zeta"]);
  });

  it("reports available context capacities without treating an output limit as a context window", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: [
      { id: "alpha", context_length: 630_000 },
      { id: "beta", context_window: 32_000 },
      { id: "unknown", max_output_tokens: 8_000 },
      { id: "invalid", context_length: -1 },
    ] })));
    const onWindows = vi.fn();
    await fetchModels(settings, new AbortController().signal, onWindows);
    expect(onWindows).toHaveBeenCalledWith({ alpha: 630_000, beta: 32_000 });
  });
});
