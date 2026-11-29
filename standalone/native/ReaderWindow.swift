import AppKit
import CryptoKit
import WebKit
import PDFKit

@MainActor final class ReaderWebView: WKWebView {
    var openURL: ((URL) -> Void)?
    var dragStateChanged: ((Bool) -> Void)?
    private func fileURL(_ sender: any NSDraggingInfo) -> URL? {
        (sender.draggingPasteboard.readObjects(forClasses: [NSURL.self],
            options: [.urlReadingFileURLsOnly: true]) as? [URL])?.first
    }
    override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        guard let url = fileURL(sender), url.pathExtension.lowercased() == "pdf" else { return [] }
        dragStateChanged?(true)
        return .copy
    }
    override func draggingExited(_ sender: (any NSDraggingInfo)?) {
        dragStateChanged?(false)
    }
    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        defer { dragStateChanged?(false) }
        guard let url = fileURL(sender), url.pathExtension.lowercased() == "pdf" else { return false }
        openURL?(url)
        return true
    }
}

@MainActor final class ReaderWindow: NSWindowController, NSWindowDelegate, NSToolbarDelegate, WKNavigationDelegate, WKUIDelegate, NSSearchFieldDelegate {
    let bridge = ViewerBridge()
    let router: ResourceRouter
    let webView: WKWebView
    let documentID: String?
    private weak var hub: DocumentHub?
    private let registeredDocument: DocumentHub.Document?
    private let page = NSTextField(string: "1")
    private let count = NSTextField(labelWithString: "/ 0")
    private let zoom = NSTextField(labelWithString: "100%")
    private let search = NSSearchField()
    private var canNavigateMatches = false {
        didSet {
            for item in window?.toolbar?.items ?? [] where isFindArrow(item.itemIdentifier) {
                item.isEnabled = canNavigateMatches
            }
        }
    }
    private var closed = false
    private var readingMode = false
    var didLoad: (() -> Void)?

    init(hub: DocumentHub, document: DocumentHub.Document?, viewerRoot: URL? = nil,
         dataStore: WKWebsiteDataStore = .default()) {
        self.hub = hub
        self.registeredDocument = document
        documentID = document?.id
        let root = viewerRoot ?? Bundle.main.resourceURL!.appendingPathComponent("Viewer")
        router = ResourceRouter(root: root)
        router.documentData = document?.data
        let config = WKWebViewConfiguration()
        config.websiteDataStore = dataStore
        config.setURLSchemeHandler(router, forURLScheme: "pdf-preview")
        let readerView = ReaderWebView(frame: .zero, configuration: config)
        readerView.openURL = { [weak hub] in hub?.open($0) }
        webView = readerView
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1180, height: 800),
            styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.minSize = NSSize(width: 820, height: 480)
        window.title = document?.url.lastPathComponent ?? "PDF Preview"
        window.isReleasedWhenClosed = false
        window.tabbingIdentifier = "PDFPreviewReader"
        window.tabbingMode = .preferred
        super.init(window: window)
        window.delegate = self
        window.contentView = webView
        webView.navigationDelegate = self
        webView.uiDelegate = self
        bridge.hub = hub
        bridge.documentID = documentID
        bridge.attach(webView)
        (webView as? ReaderWebView)?.dragStateChanged = { [weak self] active in
            self?.bridge.call("setDragState", [active])
        }
        bridge.chooseFile = { [weak hub] in hub?.chooseFile() }
        bridge.findAvailabilityChanged = { [weak self] in self?.canNavigateMatches = $0 }
        bridge.stateChanged = { [weak self] state in
            self?.page.integerValue = state.page
            self?.count.stringValue = "/ \(state.count)"
            self?.zoom.stringValue = "\(Int(min(state.zoom * 100, 100_000)))%"
        }
        bridge.languageChanged = { [weak self] preference, _ in
            let changed = Language.preference != preference
            Language.set(preference)
            guard let self else { return }
            for reader in self.hub?.windows ?? [] {
                reader.rebuildToolbar()
                if changed, reader !== self { reader.bridge.call("setLanguagePreference", [preference]) }
            }
            self.hub?.menusChanged?()
        }
        rebuildToolbar()
        var url = URLComponents()
        url.scheme = "pdf-preview"
        url.host = "app"
        url.path = "/index.html"
        url.queryItems = [URLQueryItem(name: "name", value: document?.url.lastPathComponent ?? ""),
                          URLQueryItem(name: "lang", value: Language.system)]
        if let document {
            let digest = SHA256.hash(data: document.data).map { String(format: "%02x", $0) }.joined()
            url.queryItems?.append(URLQueryItem(name: "documentKey", value: digest))
        }
        webView.load(URLRequest(url: url.url!))
    }

    required init?(coder: NSCoder) { fatalError("Programmatic windows only") }

    private func rebuildToolbar() {
        let toolbar = NSToolbar(identifier: "Reader")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        window?.toolbar = toolbar
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        ["open", "readingMode", "previousPage", "nextPage", "page", "zoomOut", "zoomIn", "zoom", "actualSize", "fitToWidth",
         "find", "findPrevious", "findNext", "openSettings"].map { .init($0) }
            + [.flexibleSpace, .init("toggleSidebar")]
    }

    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier,
                 willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        let item = NSToolbarItem(itemIdentifier: id)
        if id.rawValue == "readingMode" {
            updateReadingModeItem(item)
            item.target = self
            item.action = #selector(toggleReadingMode(_:))
            return item
        }
        if id.rawValue == "zoom" {
            item.view = zoom
            item.label = Language.text("Zoom", "Perbesaran")
            zoom.setAccessibilityLabel(item.label)
            return item
        }
        if id.rawValue == "page" {
            page.target = self
            page.action = #selector(goToPage)
            page.alignment = .right
            page.setAccessibilityLabel(Language.text("Page number", "Nomor halaman"))
            page.widthAnchor.constraint(equalToConstant: 45).isActive = true
            let stack = NSStackView(views: [page, count])
            item.view = stack
            item.label = Language.text("Page", "Halaman")
            return item
        }
        if id.rawValue == "find" {
            search.delegate = self
            search.target = self
            search.action = #selector(findNext)
            search.placeholderString = Language.text("Find in PDF", "Cari di PDF")
            search.setAccessibilityLabel(search.placeholderString)
            search.widthAnchor.constraint(equalToConstant: 160).isActive = true
            item.view = search
            item.label = search.placeholderString!
            return item
        }
        let entries: [String: (String, String, String)] = [
            "open": ("Open PDF", "Buka PDF", "folder"),
            "previousPage": ("Previous page", "Halaman sebelumnya", "chevron.up"),
            "nextPage": ("Next page", "Halaman berikutnya", "chevron.down"),
            "zoomOut": ("Zoom out", "Perkecil", "minus.magnifyingglass"),
            "zoomIn": ("Zoom in", "Perbesar", "plus.magnifyingglass"),
            "actualSize": ("Actual size", "Ukuran asli", "1.magnifyingglass"),
            "fitToWidth": ("Fit width", "Sesuaikan lebar", "arrow.left.and.right"),
            "findPrevious": ("Previous match", "Hasil sebelumnya", "chevron.left"),
            "findNext": ("Next match", "Hasil berikutnya", "chevron.right"),
            "toggleSidebar": ("Ask AI", "Tanya AI", "sparkle"),
            "openSettings": ("Settings", "Pengaturan", "gearshape"),
        ]
        guard let entry = entries[id.rawValue] else { return nil }
        item.label = Language.text(entry.0, entry.1)
        item.toolTip = item.label
        item.image = id.rawValue == "toggleSidebar"
            ? Self.assistantIcon(label: item.label)
            : NSImage(systemSymbolName: entry.2, accessibilityDescription: item.label)
        item.target = self
        item.action = #selector(toolbarAction(_:))
        if isFindArrow(id) {
            item.autovalidates = false
            item.isEnabled = canNavigateMatches
        }
        return item
    }

    private static func assistantIcon(label: String) -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { _ in
            NSColor.black.setFill()
            for (x, y, radius) in [(7.0, 7.0, 6.5), (14.5, 14.5, 3.0)] {
                let star = NSBezierPath()
                star.move(to: NSPoint(x: x, y: y + radius))
                for (dx, dy) in [(0.27, 0.27), (1, 0), (0.27, -0.27), (0, -1),
                                 (-0.27, -0.27), (-1, 0), (-0.27, 0.27)] {
                    star.line(to: NSPoint(x: x + dx * radius, y: y + dy * radius))
                }
                star.close()
                star.fill()
            }
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = label
        return image
    }

    private func updateReadingModeItem(_ item: NSToolbarItem) {
        item.label = readingMode
            ? Language.text("Exit Reading Mode", "Keluar dari Mode Baca")
            : Language.text("Reading Mode", "Mode Baca")
        item.toolTip = item.label
        item.image = NSImage(systemSymbolName: readingMode ? "book.fill" : "book",
                             accessibilityDescription: item.label)
    }

    @objc private func toggleReadingMode(_ item: NSToolbarItem) {
        readingMode.toggle()
        updateReadingModeItem(item)
        bridge.call("setReadingMode", [readingMode])
    }

    private func isFindArrow(_ id: NSToolbarItem.Identifier) -> Bool {
        id.rawValue == "findPrevious" || id.rawValue == "findNext"
    }

    @objc private func toolbarAction(_ sender: NSToolbarItem) {
        if isFindArrow(sender.itemIdentifier), !canNavigateMatches { return }
        if sender.itemIdentifier.rawValue == "open" { hub?.chooseFile() }
        else { bridge.call(sender.itemIdentifier.rawValue) }
    }

    @objc private func goToPage() { bridge.call("goToPage", [page.integerValue]) }

    func controlTextDidChange(_ obj: Notification) {
        let query = search.stringValue
        if query.isEmpty { clearFind(); return }
        canNavigateMatches = false
        bridge.call("find", [query])
    }
    @objc func focusFind() { window?.makeFirstResponder(search) }
    @objc private func findNext() {
        if canNavigateMatches { bridge.call("findNext") }
    }
    @objc func clearFind() {
        canNavigateMatches = false
        search.stringValue = ""
        bridge.call("clearFind")
    }
    @objc func printPDF() {
        guard let document = registeredDocument else { return }
        if document.pdf.isLocked {
            let alert = NSAlert()
            alert.messageText = Language.text("Unlock PDF to print", "Buka kunci PDF untuk mencetak")
            let password = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
            alert.accessoryView = password
            alert.addButton(withTitle: Language.text("Unlock", "Buka kunci"))
            alert.addButton(withTitle: Language.text("Cancel", "Batal"))
            guard let window else { return }
            alert.beginSheetModal(for: window) { [weak self] response in
                guard response == .alertFirstButtonReturn else { return }
                if document.pdf.unlock(withPassword: password.stringValue) { self?.printPDF() }
                else {
                    let failed = NSAlert()
                    failed.messageText = Language.text("Incorrect password.", "Kata sandi salah.")
                    failed.beginSheetModal(for: window)
                }
            }
            return
        }
        guard let operation = document.pdf.printOperation(for: NSPrintInfo.shared, scalingMode: .pageScaleToFit, autoRotate: true),
              let window else { return }
        operation.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        bridge.refreshDocuments()
        didLoad?()
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        // A page must never navigate away and retain access to the native handlers.
        decisionHandler(HostPolicy.acceptsFrame(url: navigationAction.request.url,
            isMainFrame: navigationAction.targetFrame?.isMainFrame == true) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
        guard !closed, let window else { completionHandler(); return }
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
        guard !closed, let window else { completionHandler(false); return }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: Language.text("Continue", "Lanjutkan"))
        alert.addButton(withTitle: Language.text("Cancel", "Batal"))
        alert.beginSheetModal(for: window) { response in completionHandler(response == .alertFirstButtonReturn) }
    }

    func windowWillClose(_ notification: Notification) { closeResources() }

    func closeResources() {
        guard !closed else { return }
        closed = true
        bridge.close()
        router.close()
        webView.stopLoading()
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        didLoad = nil
        (webView as? ReaderWebView)?.openURL = nil
        hub?.remove(self)
    }
}
