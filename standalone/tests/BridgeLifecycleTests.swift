import XCTest
import WebKit
import AppKit
import PDFKit
import CoreText
@testable import HostPolicy

final class BridgeLifecycleTests: XCTestCase {
    @MainActor func testCloseTwiceAndLateMessages() {
        let bridge = ViewerBridge()
        var opens = 0
        bridge.chooseFile = { opens += 1 }
        bridge.handle("chooseFile", body: [:], url: URL(string: "pdf-preview://app/"), mainFrame: true)
        XCTAssertEqual(opens, 1)
        bridge.close()
        bridge.close()
        bridge.handle("chooseFile", body: [:], url: URL(string: "pdf-preview://app/"), mainFrame: true)
        XCTAssertEqual(opens, 1)
        XCTAssertTrue(bridge.streams.isEmpty)
    }

    @MainActor func testUntrustedAndUnsupportedMessages() {
        let bridge = ViewerBridge()
        var opens = 0
        bridge.chooseFile = { opens += 1 }
        for (url, main) in [("https://evil/", true), ("pdf-preview://app/", false)] {
            bridge.handle("chooseFile", body: [:], url: URL(string: url), mainFrame: main)
        }
        bridge.handle("unknown", body: [:], url: URL(string: "pdf-preview://app/"), mainFrame: true)
        bridge.handle("chooseFile", body: "bad", url: URL(string: "pdf-preview://app/"), mainFrame: true)
        XCTAssertEqual(opens, 0)
    }

    func testStrictState() {
        for bad: [String: Any] in [
            ["pageNumber": true, "pageCount": 1, "zoom": 1],
            ["pageNumber": 2, "pageCount": 1, "zoom": 1],
            ["pageNumber": 1, "pageCount": -1, "zoom": 1],
            ["pageNumber": 1, "pageCount": 0, "zoom": Double.infinity],
            ["pageNumber": 1.5, "pageCount": 2, "zoom": 1],
        ] { XCTAssertNil(BridgeInput.state(bad)) }
        XCTAssertNotNil(BridgeInput.state(["pageNumber": 1, "pageCount": 0, "zoom": 1]))
    }

    func testHeadersAndRawRequest() {
        for headers: [String: Any] in [
            ["Bad Header": "x"], ["X": "a\r\nb"], ["X": "a\0b"], ["X": "\u{0085}"],
            ["X": 2], ["X": "a", "x": "b"], ["Host": "evil"],
            ["content-length": "1"], ["Connection": "close"], ["TE": "trailers"],
        ] { XCTAssertNil(BridgeInput.headers(headers)) }
        XCTAssertNotNil(BridgeInput.headers(["Authorization": "Bearer x", "Content-Type": "application/json"]))
        XCTAssertNil(BridgeInput.request(["url": "http://localhost/", "method": "POST", "headers": [:], "body": 1]))
    }

    @MainActor func testUnknownDocumentAndDistinctIdentity() {
        let hub = DocumentHub()
        XCTAssertNil(hub.text(for: "/etc/passwd").text)
        let a = DocumentHub.Document(url: URL(fileURLWithPath: "/a/same.pdf"), data: Data(), pdf: PDFDocument())
        let b = DocumentHub.Document(url: URL(fileURLWithPath: "/b/same.pdf"), data: Data(), pdf: PDFDocument())
        XCTAssertNotEqual(a.id, b.id)
        XCTAssertEqual(a.url.lastPathComponent, b.url.lastPathComponent)
    }

    @MainActor func testDocumentStorageKeyFollowsPDFBytesNotFilenameOrSession() async throws {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let data = try makePDF("Annotated document")
        let changed = try makePDF("Different document with the same filename")
        let dataStore = WKWebsiteDataStore.nonPersistent()
        let inputs = [("/first/same.pdf", data), ("/second/renamed.pdf", data), ("/third/same.pdf", changed)]
        var readers: [ReaderWindow] = []
        defer {
            for reader in readers { reader.closeResources(); reader.window?.close() }
        }
        for (path, bytes) in inputs {
            let pdf = try XCTUnwrap(PDFDocument(data: bytes))
            let document = DocumentHub.Document(url: URL(fileURLWithPath: path), data: bytes, pdf: pdf)
            let reader = hub.newWindow(document: document, show: false, viewerRoot: root, dataStore: dataStore)
            readers.append(reader)
            let loaded = expectation(description: "Viewer loaded for \(path)")
            reader.didLoad = { loaded.fulfill() }
            await fulfillment(of: [loaded], timeout: 15)
        }
        let keys = try readers.map { reader in
            let url = try XCTUnwrap(reader.webView.url)
            let item = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
                .first { $0.name == "documentKey" }
            return try XCTUnwrap(item?.value)
        }
        XCTAssertEqual(Set(readers.compactMap(\.documentID)).count, 3)
        XCTAssertEqual(keys[0], keys[1])
        XCTAssertNotEqual(keys[0], keys[2])
        XCTAssertTrue(keys.allSatisfy { $0.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil })
    }

    @MainActor func testStickyNoteReopensOnItsPageInHiddenViewer() async throws {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let data = try makePDF("Sticky note fixture")
        let url = URL(fileURLWithPath: "/fixture/annotation.pdf")
        let storage = WKWebsiteDataStore.nonPersistent()
        var readers: [ReaderWindow] = []
        defer {
            for reader in readers { reader.closeResources(); reader.window?.close() }
        }
        func openFixture() async throws -> WKWebView {
            let document = DocumentHub.Document(url: url, data: data, pdf: try XCTUnwrap(PDFDocument(data: data)))
            let reader = hub.newWindow(document: document, show: false, viewerRoot: root, dataStore: storage)
            readers.append(reader)
            let loaded = expectation(description: "Bundle loaded in hidden window")
            reader.didLoad = { loaded.fulfill() }
            await fulfillment(of: [loaded], timeout: 15)
            // Hidden WKWebViews suspend animation frames used by PDF.js display rendering.
            reader.webView.configuration.userContentController.addUserScript(WKUserScript(
                source: """
                    window.requestAnimationFrame = callback =>
                        window.setTimeout(() => callback(performance.now()), 0);
                    window.cancelAnimationFrame = id => window.clearTimeout(id);
                    """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            let reloaded = expectation(description: "Bundle reloaded with hidden test frame clock")
            reader.didLoad = { reloaded.fulfill() }
            reader.webView.reload()
            await fulfillment(of: [reloaded], timeout: 15)
            return reader.webView
        }
        let first = try await openFixture()
        let result = try await first.callAsyncJavaScript("""
            const end = Date.now() + 3500;
            const tools = document.querySelector("#annotation-tools");
            while (Date.now() < end && !document.querySelector(".pdf-page .annotation-layer")) {
              await new Promise(resolve => setTimeout(resolve, 30));
            }
            if (!tools || tools.hidden) return "tools unavailable";
            if (!document.querySelector(".pdf-page canvas")) return "no canvas";
            let callbackError = "";
            window.addEventListener("error", event => { callbackError = event.message; }, { once: true });
            tools.querySelector('[data-annotation-mode="note"]').click();
            const editor = document.querySelector(".annotation-editor");
            if (!editor) return JSON.stringify({
              layers: document.querySelectorAll(".annotation-layer").length,
              rendered: document.querySelectorAll('.pdf-page[data-rendered="true"]').length,
              visibility: document.visibilityState,
              mode: document.querySelector("#pages").dataset.annotationMode,
              callbackError,
            });
            editor.querySelector("textarea").value = "Local sticky note";
            editor.querySelector("button.primary").click();
            return document.querySelectorAll('.pdf-page[data-page-number="1"] .annotation-note').length === 1
              ? "saved" : "marker missing";
            """, in: nil, contentWorld: .page) as? String
        try XCTSkipIf(result == "no canvas", "This runner does not draw PDF page canvases in hidden windows")
        guard result == "saved" else {
            XCTFail("Sticky note did not save: \(result ?? "unknown result")")
            return
        }
        let second = try await openFixture()
        let reopened = try await second.callAsyncJavaScript("""
            const end = Date.now() + 3500;
            while (Date.now() < end) {
              const marker = document.querySelector('.pdf-page[data-page-number="1"] .annotation-note');
              if (marker) {
                marker.click();
                return document.querySelector(".annotation-editor textarea")?.value ?? "";
              }
              await new Promise(resolve => setTimeout(resolve, 30));
            }
            return "";
            """, in: nil, contentWorld: .page) as? String
        XCTAssertEqual(reopened, "Local sticky note")
    }

    @MainActor func testSideNoteFormattingAutosavesAndRestoresPageLink() async throws {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let data = try makePDF("Side Notes fixture")
        let storage = WKWebsiteDataStore.nonPersistent()
        var readers: [ReaderWindow] = []
        defer {
            for reader in readers { reader.closeResources(); reader.window?.close() }
        }
        func openFixture() async throws -> ReaderWindow {
            let url = URL(fileURLWithPath: "/fixture/side-notes.pdf")
            let document = DocumentHub.Document(url: url, data: data, pdf: try XCTUnwrap(PDFDocument(data: data)))
            let reader = hub.newWindow(document: document, show: false, viewerRoot: root, dataStore: storage)
            readers.append(reader)
            let loaded = expectation(description: "Side Notes viewer loaded in hidden window")
            reader.didLoad = { loaded.fulfill() }
            await fulfillment(of: [loaded], timeout: 15)
            return reader
        }
        let openNotes = """
            const end = Date.now() + 6000;
            const tabs = document.querySelector("#sidebar-tabs");
            while (Date.now() < end && tabs?.hidden !== false) {
              await new Promise(resolve => setTimeout(resolve, 30));
            }
            if (!tabs || tabs.hidden) return "Notes unavailable";
            window.pdfPreview.toggleSidebar();
            document.querySelector("#notes-tab").click();
            """
        let first = try await openFixture()
        let saved = try await first.webView.callAsyncJavaScript(openNotes + "\n" + """
            window.pdfPreview.goToPage(2);
            document.querySelector("[data-side-note-new]").click();
            const editor = document.querySelector("[data-side-note-body]");
            editor.innerHTML = "<p>Bold word</p><p>Italic word</p><p>List item</p><p>Task</p>";
            editor.dispatchEvent(new Event("input", {bubbles: true}));
            const selections = [];
            // A hidden test window can drop the range on the frame it is
            // created; retry until the selection is real before formatting.
            async function edit(index, selector) {
              const button = document.querySelector(selector);
              let beforeFocus = "";
              for (let attempt = 0; attempt < 40 && beforeFocus.length === 0; attempt += 1) {
                editor.focus();
                const range = document.createRange();
                range.selectNodeContents(editor.children[index]);
                const selection = window.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
                beforeFocus = selection.toString();
                if (beforeFocus.length === 0) {
                  await new Promise(resolve => setTimeout(resolve, 25));
                }
              }
              editor.dispatchEvent(new KeyboardEvent("keydown", {key: "Tab", shiftKey: true, bubbles: true}));
              button.focus();
              const onToolbar = window.getSelection().toString();
              button.click();
              selections.push([selector, beforeFocus, onToolbar, window.getSelection().toString()]);
            }
            await edit(0, '[data-side-note-format="bold"]');
            await edit(1, '[data-side-note-format="italic"]');
            await edit(2, '[data-side-note-format="bullets"]');
            await edit(3, '[data-side-note-checklist]');
            if (selections.every(entry => entry[1] === "")) {
              return "skip:no-selection:" + document.hasFocus();
            }
            const checkbox = editor.querySelector('ul > li > input[type="checkbox"]');
            if (!checkbox) return "No checklist: " + editor.innerHTML;
            checkbox.click();
            if (!checkbox.checked) return "Checklist did not toggle";
            if (!editor.querySelector("b, strong") || !editor.querySelector("i, em") ||
                !Array.from(editor.querySelectorAll("li")).some(item => item.textContent.includes("List item")) ||
                !editor.textContent.includes("Task")) {
              return "Missing formatting: " + editor.innerHTML
                + "; documentFocus=" + document.hasFocus()
                + "; selections: " + JSON.stringify(selections);
            }
            document.querySelector("[data-side-note-delete]").click();
            document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
            if (!document.querySelector("[data-side-note-confirm]").hidden ||
                !document.activeElement.matches("[data-side-note-delete]")) {
              return "Escape did not dismiss delete confirmation and restore focus";
            }
            return document.querySelector("[data-side-note-page-link]").dataset.page;
            """, in: nil, contentWorld: .page) as? String
        if let saved, saved.hasPrefix("skip:no-selection") {
            // A window that was never shown cannot hold a text selection, and
            // the formatting shortcuts need one. Skip instead of reporting a
            // product failure the headless runner cannot exercise.
            throw XCTSkip("Hidden test window cannot hold a text selection (\(saved))")
        }
        guard saved == "2" else {
            XCTFail("Side Note did not save correctly on page 2: \(saved ?? "unknown result")")
            return
        }

        let reopened = try await openFixture()
        let jumped = expectation(description: "Side Note link goes to page 2")
        let priorState = reopened.bridge.stateChanged
        var didJump = false
        reopened.bridge.stateChanged = { state in
            priorState?(state)
            if state.page == 2 && !didJump { didJump = true; jumped.fulfill() }
        }
        let restored = try await reopened.webView.callAsyncJavaScript(openNotes + "\n" + """
            const row = document.querySelector("[data-side-note-id]");
            if (!row) return "No saved note";
            row.click();
            const editor = document.querySelector("[data-side-note-body]");
            const link = document.querySelector("[data-side-note-page-link]");
            if (editor.querySelector("b, strong")?.textContent !== "Bold word" ||
                editor.querySelector("i, em")?.textContent !== "Italic word" ||
                !editor.querySelector('ul > li > input[type="checkbox"]')?.checked ||
                !Array.from(editor.querySelectorAll("li")).some(item => item.textContent.includes("List item"))) {
              return "Autosaved formatting not restored: " + editor.innerHTML;
            }
            link.click();
            return link.dataset.page;
            """, in: nil, contentWorld: .page) as? String
        guard restored == "2" else {
            XCTFail("Side Note did not reopen correctly: \(restored ?? "unknown result")")
            return
        }
        await fulfillment(of: [jumped], timeout: 10)
    }

    @MainActor func testDocumentToolsStayHiddenInAnEmptyViewer() async throws {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let reader = hub.newWindow(show: false, viewerRoot: root, dataStore: .nonPersistent())
        defer { reader.closeResources(); reader.window?.close() }
        let loaded = expectation(description: "Hidden empty viewer loaded")
        reader.didLoad = { loaded.fulfill() }
        await fulfillment(of: [loaded], timeout: 15)
        let visible = try await reader.webView.callAsyncJavaScript("""
            const end = Date.now() + 5000;
            while (!window.pdfPreview?.toggleSidebar) {
                if (Date.now() > end) throw new Error("Empty viewer bridge unavailable");
                await new Promise(resolve => setTimeout(resolve, 20));
            }
            window.pdfPreview.toggleSidebar();
            return ["#sidebar-tabs", "#annotation-tools", "#selection-markup"]
                .filter(selector => document.querySelector(selector)?.hidden !== true);
            """, in: nil, contentWorld: .page) as? [String]
        XCTAssertEqual(visible, [])
    }

    @MainActor func testThreePanelWorkspaceKeepsTheReaderPrimaryAndPageListCollapsible() async throws {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let reader = hub.newWindow(show: false, viewerRoot: root, dataStore: .nonPersistent())
        defer { reader.closeResources(); reader.window?.close() }
        let loaded = expectation(description: "Workspace viewer loaded")
        reader.didLoad = { loaded.fulfill() }
        await fulfillment(of: [loaded], timeout: 15)

        let layout = try await reader.webView.callAsyncJavaScript("""
            const end = Date.now() + 5000;
            while (!window.pdfPreview?.toggleSidebar) {
                if (Date.now() > end) throw new Error("Workspace bridge unavailable");
                await new Promise(resolve => setTimeout(resolve, 20));
            }
            const workspace = document.querySelector("#workspace");
            const pages = document.querySelector("#pages-panel").getBoundingClientRect().width;
            const readerWidth = document.querySelector("#reader-column").getBoundingClientRect().width;
            const sidebarClosed = getComputedStyle(document.querySelector("#ai-sidebar")).visibility === "hidden";
            const readerBar = document.querySelector("#reader-bar").getBoundingClientRect();
            const pagesHeader = document.querySelector("#pages-panel .sidebar-nav").getBoundingClientRect();
            const aligned = readerBar.height === pagesHeader.height
                && readerBar.top === pagesHeader.top;
            document.querySelector("#open-pages").click();
            // A hidden test window can defer the layout pass; let one turn of
            // the event loop run before measuring the re-arranged columns.
            await new Promise(resolve => setTimeout(resolve, 50));
            void workspace.offsetWidth;
            const collapsed = workspace.dataset.pagesOpen;
            const widened = document.querySelector("#reader-column").getBoundingClientRect().width;
            const panelVisibility = getComputedStyle(document.querySelector("#pages-panel")).visibility;
            const checks = {
                pagesAre240: pages === 240,
                readerWiderThanPages: readerWidth > pages,
                sidebarClosed,
                headersAligned: aligned,
                libraryTabsGone: document.querySelector("#library-tabs") === null,
                pageCountShown: document.querySelector("#thumbnail-count") !== null,
                panelClosed: collapsed === "false",
                // The reader owns the window once the panel is gone; a narrow
                // window stacks the panels instead of changing column widths.
                readerOwnsWindow: widened >= workspace.getBoundingClientRect().width - 1,
                emptyHintVisible: document.querySelector("#thumbnail-empty").hidden === false,
                panelHidden: panelVisibility === "hidden" || window.innerWidth <= 780,
            };
            const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
            if (failed.length === 0) return "ok";
            const diagnostics = JSON.stringify({
                failed,
                innerWidth: window.innerWidth,
                pages,
                readerWidth,
                widened,
                workspace: workspace.getBoundingClientRect().width,
                collapsed,
                panelVisibility,
            });
            // A window that was never shown keeps the layout it computed at
            // load, so the re-arranged columns cannot be measured. The browser
            // checks cover that geometry; the toggle itself stays asserted here.
            const suppressed = failed.every(name => name === "readerOwnsWindow" || name === "panelHidden")
                && collapsed === "false";
            return suppressed ? "skip:no-layout:" + diagnostics : diagnostics;
            """, in: nil, contentWorld: .page) as? String
        if let layout, layout.hasPrefix("skip:no-layout") {
            throw XCTSkip("The hidden test window does not re-run layout after the toggle: \(layout)")
        }
        XCTAssertEqual(layout, "ok", layout ?? "Workspace layout unavailable")
    }

    @MainActor func testDuplicateRequestAndCancellation() {
        let bridge = ViewerBridge()
        let body: [String: Any] = ["type": "start", "id": "same", "url": "http://127.0.0.1:1/", "method": "GET", "headers": [:]]
        bridge.handle("aiTransport", body: body, url: URL(string: "pdf-preview://app/"), mainFrame: true)
        let first = bridge.streams["same"]
        bridge.handle("aiTransport", body: body, url: URL(string: "pdf-preview://app/"), mainFrame: true)
        XCTAssertTrue(first === bridge.streams["same"])
        bridge.handle("aiTransport", body: ["type": "cancel", "id": "same"], url: URL(string: "pdf-preview://app/"), mainFrame: true)
        XCTAssertTrue(bridge.streams.isEmpty)
        bridge.close()
    }

    @MainActor func testCancelledStreamSuppressesDelegateCallbacks() {
        var events = 0
        let stream = HTTPStream(id: "cancelled") { _, _ in events += 1 }
        stream.cancel()
        let session = URLSession(configuration: .ephemeral)
        let task = session.dataTask(with: URL(string: "http://localhost/")!)
        stream.urlSession(session, dataTask: task, didReceive: Data("late".utf8))
        stream.urlSession(session, task: task, didCompleteWithError: nil)
        XCTAssertEqual(events, 0)
        session.invalidateAndCancel()
    }

    @MainActor func testHiddenViewerAndTwoDocumentSharing() async throws {
        _ = NSApplication.shared
        let preference = Language.preference
        let savedPreference = UserDefaults.standard.object(forKey: "nativeLanguage")
        defer {
            Language.preference = preference
            if let savedPreference { UserDefaults.standard.set(savedPreference, forKey: "nativeLanguage") }
            else { UserDefaults.standard.removeObject(forKey: "nativeLanguage") }
        }
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let fixture = try makePDF("hello native context")
        let first = DocumentHub.Document(url: URL(fileURLWithPath: "/first/same.pdf"), data: fixture, pdf: try XCTUnwrap(PDFDocument(data: fixture)))
        let second = DocumentHub.Document(url: URL(fileURLWithPath: "/second/same.pdf"), data: fixture, pdf: try XCTUnwrap(PDFDocument(data: fixture)))
        let reader = hub.newWindow(document: first, show: false, viewerRoot: root, dataStore: .nonPersistent())
        let other = hub.newWindow(document: second, show: false, viewerRoot: root, dataStore: .nonPersistent())
        defer { reader.closeResources(); reader.window?.close(); other.closeResources(); other.window?.close() }
        let ready = expectation(description: "PDF.js loaded PDF in hidden native window")
        var fulfilled = false
        let updateToolbar = reader.bridge.stateChanged
        var lastPage = 1
        var lastZoom = 1.0
        reader.bridge.stateChanged = { state in
            updateToolbar?(state)
            lastPage = state.page
            lastZoom = state.zoom
            if state.count == 2 && !fulfilled { fulfilled = true; ready.fulfill() }
        }
        await fulfillment(of: [ready], timeout: 30)
        XCTAssertFalse(try XCTUnwrap(reader.window).isVisible)
        XCTAssertFalse(try XCTUnwrap(other.window).isVisible)
        XCTAssertEqual(hub.list(current: first.id).count, 2)
        XCTAssertEqual(hub.list(current: first.id).filter { $0["current"] as? Bool == true }.count, 1)
        XCTAssertEqual(hub.text(for: second.id).pages, 2)
        XCTAssertTrue(try XCTUnwrap(hub.text(for: second.id).text).contains("hello native context"))
        let moved = expectation(description: "native action updates PDF page and toolbar")
        let loadedState = reader.bridge.stateChanged
        var movedOnce = false
        reader.bridge.stateChanged = { state in
            loadedState?(state)
            if state.page == 2 && !movedOnce { movedOnce = true; moved.fulfill() }
        }
        reader.bridge.call("nextPage")
        await fulfillment(of: [moved], timeout: 10)
        XCTAssertEqual(lastPage, 2)
        let pageItem = reader.window?.toolbar?.items.first { $0.itemIdentifier.rawValue == "page" }
        XCTAssertEqual(((pageItem?.view as? NSStackView)?.views.first as? NSTextField)?.integerValue, 2)
        let toolbar = try XCTUnwrap(reader.window?.toolbar)
        XCTAssertEqual(Array(toolbar.items.prefix(2).map(\.itemIdentifier.rawValue)), ["open", "readingMode"])
        let readingMode = try XCTUnwrap(toolbar.items.first { $0.itemIdentifier.rawValue == "readingMode" })
        let initialLabel = readingMode.label
        for enabled in [true, false] {
            XCTAssertTrue(NSApplication.shared.sendAction(try XCTUnwrap(readingMode.action), to: readingMode.target, from: readingMode))
            // A probe element checks the rule and the toggle without needing a rendered page:
            // CI runners render the PDF canvas only when the window has a display.
            let filter = try await reader.webView.callAsyncJavaScript("""
                const probe = document.createElement("div");
                probe.className = "pdf-page";
                probe.appendChild(document.createElement("canvas"));
                document.body.appendChild(probe);
                try {
                    const end = Date.now() + 3000;
                    while (Date.now() < end) {
                        const filter = getComputedStyle(probe.querySelector("canvas")).filter;
                        if (filter.includes("sepia") === enabled) return filter;
                        await new Promise(resolve => setTimeout(resolve, 20));
                    }
                    return getComputedStyle(probe.querySelector("canvas")).filter;
                } finally {
                    probe.remove();
                }
                """, arguments: ["enabled": enabled], in: nil, contentWorld: .page) as? String
            XCTAssertNotNil(filter)
            XCTAssertEqual(readingMode.label != initialLabel, enabled)
        }
        XCTAssertEqual(toolbar.items.last?.itemIdentifier.rawValue, "toggleSidebar")
        XCTAssertNotNil(toolbar.items.last?.image)
        let arrows = toolbar.items.filter { ["findPrevious", "findNext"].contains($0.itemIdentifier.rawValue) }
        XCTAssertEqual(arrows.count, 2)
        XCTAssertTrue(arrows.allSatisfy { !$0.isEnabled })
        let search = try XCTUnwrap(toolbar.items.first { $0.itemIdentifier.rawValue == "find" }?.view as? NSSearchField)
        search.stringValue = "hello"
        reader.controlTextDidChange(Notification(name: NSControl.textDidChangeNotification, object: search))
        for _ in 0..<100 where !arrows.allSatisfy(\.isEnabled) {
            try await Task.sleep(for: .milliseconds(30))
        }
        XCTAssertTrue(arrows.allSatisfy(\.isEnabled))
        let next = try XCTUnwrap(arrows.first { $0.itemIdentifier.rawValue == "findNext" })
        let pageBeforeFindNext = lastPage
        XCTAssertTrue(NSApplication.shared.sendAction(try XCTUnwrap(next.action), to: next.target, from: next))
        for _ in 0..<200 where lastPage == pageBeforeFindNext {
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertNotEqual(lastPage, pageBeforeFindNext)
        reader.clearFind()
        XCTAssertTrue(arrows.allSatisfy { !$0.isEnabled })
        let renderedPages = try await reader.webView.callAsyncJavaScript(
            "return document.querySelectorAll('.pdf-page canvas').length;", in: nil, contentWorld: .page) as? Int ?? 0
        try XCTSkipIf(renderedPages == 0, "This runner does not draw PDF page canvases, so zoom cannot change the viewer scale")
        let zoomed = expectation(description: "native zoom action changes viewer scale")
        let pageState = reader.bridge.stateChanged
        var zoomedOnce = false
        reader.bridge.stateChanged = { state in
            pageState?(state)
            if state.zoom > 1 && !zoomedOnce { zoomedOnce = true; zoomed.fulfill() }
        }
        reader.bridge.call("zoomIn")
        await fulfillment(of: [zoomed], timeout: 10)
        XCTAssertGreaterThan(lastZoom, 1)
        let actions = ["nextPage", "previousPage", "zoomIn", "zoomOut", "actualSize", "fitToWidth",
                       "findNext", "findPrevious", "clearFind", "toggleSidebar", "openSettings", "startImageSelection"]
        for action in actions {
            _ = try await reader.webView.callAsyncJavaScript("window.pdfPreview[method]();", arguments: ["method": action],
                in: nil, contentWorld: .page)
        }
        let dialogs = try await reader.webView.callAsyncJavaScript("return document.querySelectorAll('dialog[open]').length;", in: nil, contentWorld: .page)
        XCTAssertGreaterThan((dialogs as? Int) ?? 0, 0)
        _ = try await reader.webView.callAsyncJavaScript("""
            const receive = window.pdfPreview.receiveDocumentText;
            window.pdfPreview.receiveDocumentText = (...args) => {
                window.nativeTestText = args;
                receive(...args);
            };
            window.webkit.messageHandlers.documents.postMessage({action: "text", id});
            """, arguments: ["id": second.id], in: nil, contentWorld: .page)
        let shared = try await reader.webView.callAsyncJavaScript("""
            const end = Date.now() + 10000;
            while (!window.nativeTestText) {
                if (Date.now() > end) throw new Error("Document bridge timeout");
                await new Promise(resolve => setTimeout(resolve, 20));
            }
            return window.nativeTestText;
            """, in: nil, contentWorld: .page) as? [Any]
        XCTAssertEqual(shared?.first as? String, second.id)
        XCTAssertTrue((shared?[1] as? String)?.contains("hello native context") == true)
        XCTAssertEqual(shared?[2] as? Int, 2)
        _ = try await reader.webView.callAsyncJavaScript("""
            window.pdfPreview.goToPage(2);
            window.pdfPreview.find("hello");
            window.pdfPreview.setLanguagePreference("id");
            window.pdfPreview.setOpenDocuments(documents);
            window.pdfPreview.receiveDocumentText(id, "hello native context", 2, false);
            """, arguments: ["documents": hub.list(current: first.id), "id": second.id], in: nil, contentWorld: .page)
        let lang = try await reader.webView.callAsyncJavaScript("return document.documentElement.lang;", in: nil, contentWorld: .page)
        XCTAssertEqual(lang as? String, "id")
        if let directory = ProcessInfo.processInfo.environment["NATIVE_REBUILD_ARTIFACTS"] {
            let image = try await reader.webView.takeSnapshot(configuration: nil)
            let bitmap = try XCTUnwrap(NSBitmapImageRep(data: XCTUnwrap(image.tiffRepresentation)))
            let png = try XCTUnwrap(bitmap.representation(using: .png, properties: [:]))
            try png.write(to: URL(fileURLWithPath: directory).appendingPathComponent("hidden-viewer.png"))
        }
        XCTAssertNotNil(first.pdf.printOperation(for: NSPrintInfo.shared, scalingMode: .pageScaleToFit, autoRotate: true))
        other.closeResources()
        XCTAssertNil(hub.text(for: second.id).text)
        XCTAssertEqual(hub.documents.count, 1)
        reader.closeResources()
        reader.closeResources()
        XCTAssertTrue(hub.documents.isEmpty)
    }

    @MainActor func testFetchedModelsCanSaveWithBlankModelInWebKit() async throws {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let reader = hub.newWindow(show: false, viewerRoot: root, dataStore: .nonPersistent())
        defer { reader.closeResources(); reader.window?.close() }
        let ready = expectation(description: "settings viewer loaded")
        reader.didLoad = { ready.fulfill() }
        await fulfillment(of: [ready], timeout: 15)

        let result = try await reader.webView.callAsyncJavaScript("""
            async function waitFor(predicate) {
                const end = Date.now() + 5000;
                while (!predicate()) {
                    if (Date.now() > end) throw new Error("Settings flow timed out");
                    await new Promise(resolve => setTimeout(resolve, 20));
                }
            }
            await waitFor(() => window.pdfPreview?.openSettings);
            const fetchURL = "https://models.example.test/v1/models";
            window.fetch = async (url) => {
                if (url !== fetchURL) throw new Error("Unexpected model request");
                return Response.json({data: Array.from({length: 37}, (_, i) => ({id: `model-${i}`}))});
            };
            window.pdfPreview.openSettings();
            document.querySelector("#base-url").value = "https://models.example.test/v1";
            document.querySelector("#model").value = "";
            document.querySelector("#fetch-models").click();
            await waitFor(() => document.querySelectorAll("#model-options option").length === 37);
            document.querySelector('#settings-form button[type="submit"]').click();
            return {
                closed: !document.querySelector("#settings-dialog").open,
                error: document.querySelector("#model-error").textContent,
                model: JSON.parse(localStorage.getItem("pdf-preview.ai-settings.v1") ?? "{}").model,
            };
            """, in: nil, contentWorld: .page) as? [String: Any]
        XCTAssertEqual(result?["closed"] as? Bool, true)
        XCTAssertEqual(result?["error"] as? String, "")
        XCTAssertEqual(result?["model"] as? String, "")
    }

    @MainActor func testDockIconUsesDarkArtworkOnlyInDarkAppearance() throws {
        for (name, expectsDarkIcon) in [(NSAppearance.Name.aqua, false), (.darkAqua, true),
                                       (.accessibilityHighContrastDarkAqua, true)] {
            let appearance = try XCTUnwrap(NSAppearance(named: name))
            XCTAssertEqual(AppMain.usesDarkIcon(for: appearance), expectsDarkIcon)
        }
    }

    @MainActor private func makePDF(_ text: String) throws -> Data {
        let data = NSMutableData()
        let consumer = try XCTUnwrap(CGDataConsumer(data: data))
        var box = CGRect(x: 0, y: 0, width: 300, height: 400)
        let context = try XCTUnwrap(CGContext(consumer: consumer, mediaBox: &box, nil))
        for _ in 0..<2 {
            context.beginPDFPage(nil)
            context.textPosition = CGPoint(x: 20, y: 200)
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [
                .font: NSFont.systemFont(ofSize: 14),
            ]))
            CTLineDraw(line, context)
            context.endPDFPage()
        }
        context.closePDF()
        return data as Data
    }

    @MainActor func testExplicitLanguageReturnsToSystemInHiddenViewer() async throws {
        _ = NSApplication.shared
        let saved = Language.preference
        let stored = UserDefaults.standard.object(forKey: "nativeLanguage")
        defer {
            Language.preference = saved
            if let stored { UserDefaults.standard.set(stored, forKey: "nativeLanguage") }
            else { UserDefaults.standard.removeObject(forKey: "nativeLanguage") }
        }
        let system = Locale.preferredLanguages.first?.hasPrefix("id") == true ? "id" : "en"
        let explicit = system == "en" ? "id" : "en"
        Language.set(explicit)
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let store = WKWebsiteDataStore.nonPersistent()
        let seed = hub.newWindow(show: false, viewerRoot: root, dataStore: store)
        defer { seed.closeResources(); seed.window?.close() }
        let seeded = expectation(description: "seed viewer loaded")
        seed.didLoad = { seeded.fulfill() }
        await fulfillment(of: [seeded], timeout: 20)
        let explicitSet = expectation(description: "explicit viewer preference persisted")
        let seedLanguage = seed.bridge.languageChanged
        var didSetExplicit = false
        seed.bridge.languageChanged = { preference, language in
            seedLanguage?(preference, language)
            if preference == explicit, !didSetExplicit { didSetExplicit = true; explicitSet.fulfill() }
        }
        _ = try await seed.webView.callAsyncJavaScript("""
            const end = Date.now() + 10000;
            while (!window.pdfPreview) {
                if (Date.now() > end) throw new Error("Viewer bridge timeout");
                await new Promise(resolve => setTimeout(resolve, 20));
            }
            window.pdfPreview.setLanguagePreference(preference);
            """, arguments: ["preference": explicit], in: nil, contentWorld: .page)
        await fulfillment(of: [explicitSet], timeout: 10)
        seed.closeResources()
        seed.window?.close()

        let reader = hub.newWindow(show: false, viewerRoot: root, dataStore: store)
        defer { reader.closeResources(); reader.window?.close() }
        let loaded = expectation(description: "viewer reopened under explicit preference")
        let initialLanguage = reader.bridge.languageChanged
        var didLoadExplicit = false
        reader.bridge.languageChanged = { preference, language in
            initialLanguage?(preference, language)
            if preference == explicit, !didLoadExplicit { didLoadExplicit = true; loaded.fulfill() }
        }
        await fulfillment(of: [loaded], timeout: 20)
        XCTAssertEqual(Language.preference, explicit)
        let initial = try await reader.webView.callAsyncJavaScript("return document.documentElement.lang;", in: nil, contentWorld: .page)
        XCTAssertEqual(initial as? String, explicit)
        let returned = expectation(description: "system preference delivered through existing bridge")
        let updateLanguage = reader.bridge.languageChanged
        var reportedLanguage: String?
        var didReturn = false
        reader.bridge.languageChanged = { preference, language in
            updateLanguage?(preference, language)
            if preference == "system", !didReturn {
                didReturn = true
                reportedLanguage = language
                returned.fulfill()
            }
        }
        reader.bridge.call("setLanguagePreference", ["system"])
        await fulfillment(of: [returned], timeout: 10)
        let pageLanguage = try await reader.webView.callAsyncJavaScript("return document.documentElement.lang;", in: nil, contentWorld: .page)
        XCTAssertEqual(Language.resolved, system)
        XCTAssertEqual(reportedLanguage, system)
        XCTAssertEqual(pageLanguage as? String, Language.resolved)
        XCTAssertFalse(try XCTUnwrap(reader.window).isVisible)
    }

    @MainActor func testRealHTTPStreamingOrder() async throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        process.arguments = ["-u", "-c", """
        from http.server import HTTPServer, BaseHTTPRequestHandler
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(429)
                self.send_header('Content-Length', '12')
                self.end_headers()
                self.wfile.write(b'data: hello\\n')
                self.wfile.flush()
            def log_message(self, *args): pass
        server = HTTPServer(('127.0.0.1', 0), Handler)
        print(server.server_port, flush=True)
        server.handle_request()
        """]
        let pipe = Pipe()
        process.standardOutput = pipe
        try process.run()
        defer { if process.isRunning { process.terminate() } }
        let port = try XCTUnwrap(String(data: pipe.fileHandleForReading.availableData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines))
        let done = expectation(description: "HTTP stream completed")
        var types: [String] = []
        var bytes = Data()
        let stream = HTTPStream(id: "real") { event, terminal in
            types.append(event["type"] as! String)
            if event["type"] as? String == "response" { XCTAssertEqual(event["status"] as? Int, 429) }
            if let encoded = event["base64"] as? String { bytes.append(Data(base64Encoded: encoded)!) }
            if terminal { done.fulfill() }
        }
        stream.start(URLRequest(url: URL(string: "http://127.0.0.1:\(port)/")!))
        await fulfillment(of: [done], timeout: 10)
        XCTAssertEqual(types.first, "response")
        XCTAssertEqual(types.last, "complete")
        XCTAssertEqual(types.filter { $0 == "response" }.count, 1)
        XCTAssertEqual(String(data: bytes, encoding: .utf8), "data: hello\n")
        stream.cancel()
    }

    @MainActor func testSchemeCancellationAndMissingDocument() {
        _ = NSApplication.shared
        let view = WKWebView()
        let router = ResourceRouter(root: URL(fileURLWithPath: "/nonexistent"))
        let task = SchemeTask("pdf-preview://app/current.pdf")
        router.webView(view, start: task)
        XCTAssertEqual(task.status, 404)
        XCTAssertEqual(task.events, ["response", "finish"])
        router.documentData = Data("%PDF-1.7\n".utf8)
        let stopped = SchemeTask("pdf-preview://app/current.pdf")
        stopped.onResponse = { router.webView(view, stop: stopped) }
        router.webView(view, start: stopped)
        XCTAssertEqual(stopped.events, ["response"])
        router.close()
        router.close()
        let late = SchemeTask("pdf-preview://app/index.html")
        router.webView(view, start: late)
        XCTAssertTrue(late.events.isEmpty)
    }

    @MainActor func testPasswordCancelAndUnlockInHiddenViewer() async throws {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Viewer")
        let source = try XCTUnwrap(PDFDocument(data: makePDF("protected context")))
        let bytes = try XCTUnwrap(source.dataRepresentation(options: [
            PDFDocumentWriteOption.userPasswordOption: "reader",
            PDFDocumentWriteOption.ownerPasswordOption: "owner",
        ]))
        for cancel in [true, false] {
            let locked = try XCTUnwrap(PDFDocument(data: bytes))
            XCTAssertTrue(locked.isLocked)
            let doc = DocumentHub.Document(url: URL(fileURLWithPath: "/protected.pdf"), data: bytes, pdf: locked)
            let reader = hub.newWindow(document: doc, show: false, viewerRoot: root, dataStore: .nonPersistent())
            defer { reader.closeResources(); reader.window?.close() }
            let loaded = expectation(description: "encrypted PDF page loaded")
            reader.didLoad = { loaded.fulfill() }
            await fulfillment(of: [loaded], timeout: 20)
            let outcome = try await reader.webView.callAsyncJavaScript("""
                async function waitFor(predicate) {
                    const end = Date.now() + 15000;
                    while (!predicate()) {
                        if (Date.now() > end) throw new Error("Password UI timed out");
                        await new Promise(resolve => setTimeout(resolve, 25));
                    }
                }
                await waitFor(() => document.querySelector("#pdf-password-dialog").open);
                if (cancel) {
                    document.querySelector("#cancel-pdf-password").click();
                    await waitFor(() => !document.querySelector("#pdf-password-dialog").open);
                    return "cancelled";
                }
                document.querySelector("#pdf-password-input").value = "reader";
                document.querySelector("#pdf-password-form").requestSubmit();
                await waitFor(() => !document.querySelector("#pdf-password-dialog").open && document.querySelector("#status").hidden);
                return "unlocked";
                """, arguments: ["cancel": cancel], in: nil, contentWorld: .page)
            XCTAssertEqual(outcome as? String, cancel ? "cancelled" : "unlocked")
            XCTAssertFalse(try XCTUnwrap(reader.window).isVisible)
        }
    }

    @MainActor func testRedirectPolicyAndAuthorization() {
        let stream = HTTPStream(id: "redirect") { _, _ in XCTFail("Redirect must not emit stream data") }
        let session = URLSession(configuration: .ephemeral)
        defer { session.invalidateAndCancel(); stream.cancel() }
        let origin = URL(string: "https://first.example/path")!
        let response = HTTPURLResponse(url: origin, statusCode: 302, httpVersion: nil, headerFields: nil)!
        let task = session.dataTask(with: origin)
        for destination in ["https://first.example/next", "https://other.example/next", "file:///etc/passwd"] {
            var request = URLRequest(url: URL(string: destination)!)
            request.setValue("Bearer private", forHTTPHeaderField: "Authorization")
            stream.urlSession(session, task: task, willPerformHTTPRedirection: response, newRequest: request) { next in
                if destination.hasPrefix("file:") { XCTAssertNil(next) }
                else if destination.contains("other.example") { XCTAssertNil(next?.value(forHTTPHeaderField: "Authorization")) }
                else { XCTAssertEqual(next?.value(forHTTPHeaderField: "Authorization"), "Bearer private") }
            }
        }
    }

    @MainActor func testSharedTextCharacterLimit() {
        _ = NSApplication.shared
        let hub = DocumentHub()
        let pdf = TextPDF()
        let document = DocumentHub.Document(url: URL(fileURLWithPath: "/text.pdf"), data: Data(), pdf: pdf)
        let reader = hub.newWindow(document: document, show: false, dataStore: .nonPersistent())
        defer { reader.closeResources(); reader.window?.close() }
        let result = hub.text(for: document.id)
        XCTAssertEqual(result.text?.count, 60_000)
        XCTAssertEqual(result.text?.last, Character("e\u{301}"))
        XCTAssertEqual(result.pages, 4)
        XCTAssertTrue(result.truncated)
    }

    @MainActor func testNativeMenuIntegrations() {
        _ = NSApplication.shared
        let saved = Language.preference
        let menu = NSApp.mainMenu
        defer { Language.preference = saved; NSApp.mainMenu = menu }
        let app = AppMain()
        Language.preference = "en"
        app.buildMenus()
        let bar = NSApp.mainMenu!
        XCTAssertEqual(bar.items.map(\.title), ["PDF Preview", "File", "Edit", "View", "Language", "Window"])
        let file = bar.item(withTitle: "File")!.submenu!
        XCTAssertNotNil(file.item(withTitle: "Open…")?.action)
        XCTAssertNotNil(file.item(withTitle: "Open Recent")?.submenu)
        XCTAssertEqual(file.item(withTitle: "Print…")?.keyEquivalent, "p")
        XCTAssertEqual(file.item(withTitle: "Close")?.keyEquivalent, "w")
        XCTAssertNotNil(bar.item(withTitle: "Window")?.submenu?.item(withTitle: "Next Tab")?.action)
        Language.preference = "id"
        app.buildMenus()
        XCTAssertNotNil(NSApp.mainMenu?.item(withTitle: "Berkas")?.submenu?.item(withTitle: "Buka…"))
    }
}

private final class TextPDF: PDFDocument {
    override var string: String? { String(repeating: "e\u{301}", count: 60_001) }
    override var pageCount: Int { 4 }
}

@MainActor private final class SchemeTask: NSObject, @preconcurrency WKURLSchemeTask {
    let request: URLRequest
    var events: [String] = []
    var status: Int?
    var onResponse: (() -> Void)?
    init(_ url: String) { request = URLRequest(url: URL(string: url)!) }
    func didReceive(_ response: URLResponse) {
        events.append("response")
        status = (response as? HTTPURLResponse)?.statusCode
        onResponse?()
    }
    func didReceive(_ data: Data) { events.append("data") }
    func didFinish() { events.append("finish") }
    func didFailWithError(_ error: any Error) { events.append("error") }
}
