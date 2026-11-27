import { t } from "./i18n";

interface NativeMessageHandler {
  postMessage(message: NativeRequestMessage): void;
}

interface NativeRequestMessage {
  type: "start" | "cancel";
  id: string;
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

type NativeResponseMessage =
  | { type: "response"; id: string; status: number; headers: Record<string, string> }
  | { type: "data"; id: string; base64: string }
  | { type: "complete"; id: string }
  | { type: "error"; id: string; message: string };

interface PendingRequest {
  resolve(response: Response): void;
  reject(error: Error): void;
  stream: ReadableStream<Uint8Array>;
  controller: ReadableStreamDefaultController<Uint8Array>;
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        aiTransport?: NativeMessageHandler;
      };
    };
    pdfPreviewHost: {
      receive(message: NativeResponseMessage): void;
    };
  }
}

const pending = new Map<string, PendingRequest>();

if (typeof window !== "undefined") {
  window.pdfPreviewHost = { receive: receiveNativeMessage };
}

export function hasNativeTransport(): boolean {
  return typeof window !== "undefined"
    && window.webkit?.messageHandlers?.aiTransport !== undefined;
}

export function nativeFetch(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<Response> {
  const handler = window.webkit?.messageHandlers?.aiTransport;
  if (handler === undefined) {
    return Promise.reject(new Error(t("ai.nativeUnavailable")));
  }

  const id = crypto.randomUUID();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(nextController) {
      controller = nextController;
    },
  });

  return new Promise<Response>((resolve, reject) => {
    pending.set(id, { resolve, reject, stream, controller });
    const abort = (): void => {
      handler.postMessage({ type: "cancel", id });
      failPending(id, new DOMException("The request was aborted.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });

    const headers = Object.fromEntries(new Headers(init.headers).entries());
    handler.postMessage({
      type: "start",
      id,
      url,
      method: init.method ?? "GET",
      headers,
      ...(typeof init.body === "string" ? { body: init.body } : {}),
    });
  });
}

function receiveNativeMessage(message: NativeResponseMessage): void {
  const request = pending.get(message.id);
  if (request === undefined) {
    return;
  }

  switch (message.type) {
  case "response":
    request.resolve(
      new Response(request.stream, {
        status: message.status,
        headers: message.headers,
      }),
    );
    break;
  case "data":
    request.controller.enqueue(decodeBase64(message.base64));
    break;
  case "complete":
    request.controller.close();
    pending.delete(message.id);
    break;
  case "error":
    failPending(message.id, new Error(message.message));
    break;
  }
}

function failPending(id: string, error: Error): void {
  const request = pending.get(id);
  if (request === undefined) {
    return;
  }
  request.reject(error);
  try {
    request.controller.error(error);
  } catch {
    // The response stream may already be closed.
  }
  pending.delete(id);
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
