# Native viewer bridge

Source of truth: the public interfaces in `main.ts`, `nativeTransport.ts`, and
`sidebar.ts`'s `SharedDocument` declaration; native responsibilities come from
`docs/rebuild-design.md`. This document describes the host integration
implemented under `standalone/native/`.

## Origin and resources

Load `pdf-preview://app/index.html?name=<encoded display name>&lang=en|id`.
Keep persistent WebKit storage and this origin. Only that page (or `/`) in the
main frame may send bridge messages. A resource being allowlisted does not make
it a trusted bridge page.

`HostPolicy.resourcePath` returns bundle-relative paths for `index.html`,
`pdf-viewer.js`, `pdf-viewer.css`, `pdf.worker.min.mjs`, and
`assets/empty-document.png`. `/` aliases `index.html`. `current.pdf` is a
sentinel for the window's registered document bytes, never a bundle/file path.
The page requests `./current.pdf`; return missing-document/404 in an empty window.
No other origin, asset, or filesystem path is accepted. Match canonical encoded
path spellings exactly; reject percent-encoded aliases at every depth instead of
decoding into a permitted path. Queries may carry display metadata, not paths.
Resource tasks must stop delivering callbacks after WebKit cancellation.

## Page to host

Each handler is under `window.webkit.messageHandlers.<name>.postMessage(body)`.
Reject messages from untrusted frames before interpreting their body.

| Handler | Body |
| --- | --- |
| `viewerState` | `{pageNumber:number,pageCount:number,zoom:number}` |
| `findState` | `{matches:number}`; enables stepping when there is more than one result |
| `chooseFile` | `{}` |
| `documents` | `{action:"list"}` or `{action:"text",id:string}` |
| `language` | `{preference:"system"|"en"|"id",language:"en"|"id"}` |
| `aiTransport` | `{type:"start",id:string,url:string,method:string,headers:Record<string,string>,body?:string}` or `{type:"cancel",id:string}` |

The host must validate JSON types without coercion. State page counts are finite
nonnegative integers; page numbers are positive integers, bounded by pageCount
when a document exists (the empty state is pageNumber 1/pageCount 0); zoom must
be finite and positive. Reject negative values, booleans posing as numbers,
unknown actions/languages, missing IDs, and malformed bodies.

Document IDs resolve only through the host's open-document registry. Never treat
an ID as a path. Request IDs must be nonempty strings, unique among active requests.
Cancellation of an unknown/already-finished ID is harmless.

`HostPolicy.validRequest` permits uppercase GET and POST to HTTP(S), including
remote API hosts and localhost/IPv4/IPv6 loopback. Resource hosts remain restricted
to `app`; remote network endpoints are deliberately separate. Credentials,
fragments, invalid ports, encoded/repeatedly encoded controls, unsupported
methods, non-UTF-8 bodies, nonempty GET bodies, and bodies over 1,048,576 bytes
are rejected. Empty/nil POST bodies are allowed. Reapply endpoint policy to
redirect destinations; do not forward authorization to a different origin.

The exact Task 1 request signature has no headers or raw message parameter.
Consequently its Bool result **does not validate headers or message shapes**.
Before creating a network task, the bridge adapter must require a string-to-string
headers object, nonempty ASCII HTTP token names, and values free of CR, LF, NUL,
and other controls (horizontal tab may be allowed). Reject case-insensitive
duplicate names and caller overrides of Host, Content-Length, Transfer-Encoding,
Connection, and other hop-by-hop headers; URLSession owns transport framing.
Do not silently stringify malformed header/body values. Authorization and
Content-Type must remain supported. These adapter checks require integration tests
when the native bridge is implemented.

## Host to page

Use structured JSON arguments, never interpolate untrusted strings into JS source.

`window.pdfPreview` provides:

- `nextPage()`, `previousPage()`, `goToPage(pageNumber)`.
- `zoomIn()`, `zoomOut()`, `actualSize()`, `fitToWidth()`.
- `toggleSidebar()`, `openSettings()`, `chooseFile()`, `startImageSelection()`.
- `find(query)`, `findNext()`, `findPrevious()`, `clearFind()`.
- `setLanguagePreference("system"|"en"|"id")`.
- `setOpenDocuments([{id:string,name:string,current:boolean}, ...])`.
- `receiveDocumentText(id, text:string|null, pages:number, truncated:boolean)`.

For a text request, report the registered PDF's actual nonnegative page count.
Cap text at 60,000 Swift `Character` values without splitting a grapheme;
set `truncated` when any extracted text was omitted. Use null text, zero pages,
and false truncation for missing/closed/unreadable documents. The viewer resolves
the matching pending ID once, ignores late/unknown IDs, and times out after
20 seconds. Supply refreshed document lists when document membership changes.

Deliver network events through `window.pdfPreviewHost.receive(message)`:

1. `{type:"response",id,status:number,headers:Record<string,string>}` exactly once
   before any data. HTTP error statuses are still responses, not transport errors.
2. Zero or more `{type:"data",id,base64:string}` events in byte order. Base64
   encodes the original bytes; only the viewer parses SSE.
3. For requests that remain active (not viewer-cancelled or torn down), exactly
   one terminal `{type:"complete",id}` or `{type:"error",id,message:string}`.
   Errors may precede response on start failure.

No data before response, no events after a terminal event, no duplicate response.
An error after response must fail the stream. Viewer cancellation cancels work,
removes host task/ID state, and suppresses subsequent callbacks; no terminal event
is required because the viewer already rejects its pending request on abort and
ignores events for an unknown ID. Window teardown likewise requires no terminal
event and must suppress subsequent callbacks.

## Teardown and validation limits

On window close, cancel every owned network and scheme task, discard task/ID
state, detach handlers, unregister document identity, and prevent subsequent JS
or WebKit callbacks. Do not retain the window through message handlers.
The viewer's beforeunload destroys its selection/settings/PDF controllers; it
does not cancel all native network requests, so host teardown is mandatory.

`validPDF` checks a leading `%PDF-1.0` through `%PDF-1.7` or `%PDF-2.0` header
followed by CR/LF. It is a signature gate, not full PDF parsing: PDFKit/PDF.js
must still reject corrupt files, handle passwords, and preserve a working document
when opening fails. No AppKit, network execution, text extraction/truncation,
message decoding, header enforcement, redirect handling, or lifecycle execution
is implemented by the four Task 1 policy functions.
