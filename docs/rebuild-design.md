# Native host and distribution rebuild

## Approved scope

Rebuild the AppKit host, Xcode configuration, and packaging as authorized by
the maintainer. Preserve current PDF-reader and assistant features and the
maintainer-owned artwork. Work in `standalone/` without overwriting the
existing app or changing Git remotes.

This rebuild does not cover rewriting the TypeScript viewer or changing its
storage format. It is not a clean-room project or a legal determination.
Required copyright and dependency notices remain until provenance is resolved.

## Approach

Cosmetic renaming of existing Swift/project files was rejected: it does not
produce a new implementation. Replacing the entire viewer was also excluded:
the approved scope is the native host and distribution.

Create new native source and a new Xcode project from the feature requirements
and the viewer's public message contract. Do not copy previous Swift source,
project serialization, release scripts, or icon presentation configuration.
Standard Apple framework declarations and file formats will naturally overlap.

## Boundaries

- App: `PDF Preview`; scheme: `pdf-preview-ai`; minimum macOS: `15.0`.
- Release bundle: `dev.mibp.pdfpreviewai`; Debug: `dev.mibp.pdfpreviewai.dev`.
- No Apple team, notarization, updater, personal signing identity, or new runtime dependency.
- Keep the old tree and uncommitted review fixes intact.
- No commit, remote change, release tag, or push during implementation.
- Preserve the owned light/dark PNG artwork. Use fresh asset-catalog setup
  rather than copying the old Icon Composer presentation settings.
- Package only the existing viewer output, owned artwork, and required notices
  from the old tree; record every reused resource.
- Preserve the custom origin `pdf-preview://app` and persistent WebKit storage
  to avoid gratuitously changing the existing chat/settings storage identity.
  Do not claim migration compatibility until tested.

## Native responsibilities

Programmatic AppKit startup owns windows and document identities. Reader windows
provide Open/Open Recent, native tabs, page navigation, zoom, fit width, search,
settings, assistant toggle, language preference, and PDFKit printing.
PDF opening is read-only and failures must be shown without replacing a working
document. Sharing another open PDF uses its registered identity, not a path
provided by JavaScript.

The resource router maps explicit bundle assets and the current PDF to custom
scheme requests. Reject unknown hosts, traversal, encoded traversal, and arbitrary
filesystem paths. Stop callbacks after WebKit cancels a scheme task.

The bridge accepts messages only from the trusted main frame. Native networking
supports HTTP(S) endpoints, including local servers, validates method/headers/body,
limits request bodies to 1 MiB, and cancels tasks when requested or windows close.
Only the existing viewer parses SSE.

## Viewer contract

Read `scripts/pdf-viewer-bundle/src/main.ts` and `nativeTransport.ts`, not the old
native implementation, when implementing the bridge.

- Message handlers: `viewerState`, `chooseFile`, `documents`, `language`,
  and `aiTransport`.
- Initial viewer URL includes document `name` and native `lang`; the page fetches
  `./current.pdf`. An empty window must receive a missing-document response.
- Viewer actions are exposed on `window.pdfPreview`: page/zoom/find actions,
  sidebar/settings controls, language preference, and image selection.
- `documents` accepts `{action:"list"}` or `{action:"text",id}`.
  Return `{id,name,current}` entries through `setOpenDocuments`.
  Return text with `receiveDocumentText(id,text,pages,truncated)`.
- Native streaming accepts `{type:"start",id,url,method,headers,body}` or
  `{type:"cancel",id}`. Deliver `response`, base64 `data`, `complete`, or `error`
  messages to `window.pdfPreviewHost.receive`.
- Use structured JSON/call arguments, not interpolated JavaScript strings.

## Distribution

Create an independent Xcode project and shared scheme, with new project objects
and minimal target settings. Copy viewer resources deterministically while
preserving notices. A standalone build must not compile or reference old Swift.

Create local build/archive helpers first. Then create unsigned tag-triggered
GitHub packaging and a version-pinned cask template. The archive must be named
`PDF-Preview-ai.zip` and contain `PDF Preview.app/` at its root. Publish neither
the app nor a tap until separately authorized. Do not fabricate a release digest.

## Acceptance

Policy tests must cover untrusted resource and bridge input. Verify native build,
viewer typecheck/build, lifecycle/bridge smoke tests, two-document sharing,
printing, and archive contents. Run UI checks without taking control of the
maintainer's screen. If that environment is unavailable, report UI checks as
unverified rather than claiming feature parity.
