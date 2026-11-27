import Cocoa
import PDFKit

private extension NSToolbarItem.Identifier {
    static let openPDF = NSToolbarItem.Identifier("OpenPDF")
    static let previousPage = NSToolbarItem.Identifier("PreviousPage")
    static let page = NSToolbarItem.Identifier("Page")
    static let nextPage = NSToolbarItem.Identifier("NextPage")
    static let zoomOut = NSToolbarItem.Identifier("ZoomOut")
    static let zoomIn = NSToolbarItem.Identifier("ZoomIn")
    static let fitWidth = NSToolbarItem.Identifier("FitWidth")
    static let pdfSearch = NSToolbarItem.Identifier("PDFSearch")
    static let settings = NSToolbarItem.Identifier("Settings")
    static let language = NSToolbarItem.Identifier("Language")
    static let askAI = NSToolbarItem.Identifier("AskAI")
}

final class PDFWindowController: NSWindowController, NSToolbarDelegate, NSToolbarItemValidation,
    NSMenuItemValidation, NSSearchFieldDelegate {
    private let viewerController: PDFViewerViewController
    private let toolbar = NSToolbar(identifier: "PDFToolbar")
    private let pageField = NSTextField(string: "1")
    private let pageCountLabel = NSTextField(labelWithString: "of 0")
    private var searchItem: NSSearchToolbarItem?
    private var languageControl: NSSegmentedControl?
    private var pageCount = 0
    private var zoom = 1.0
    private var lastQuery = ""
    private(set) var presentsDocument = false

    init() {
        viewerController = PDFViewerViewController()
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1180, height: 760),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.contentViewController = viewerController
        window.setContentSize(NSSize(width: 1180, height: 760))
        window.minSize = NSSize(width: 720, height: 480)
        window.tabbingIdentifier = "PDFPreview"
        window.tabbingMode = .preferred
        window.toolbarStyle = .unified
        super.init(window: window)
        configureToolbar()
        viewerController.onStateChange = { [weak self] state in
            self?.apply(state)
        }
        shouldCascadeWindows = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("PDFWindowController does not support coder initialization")
    }

    func display(data: Data, fileName: String) {
        presentsDocument = true
        closePlaceholderWindows()
        viewerController.display(data: data, fileName: fileName)
        viewerController.currentFilePath = (document as? PDFDocument)?.fileURL?.path
        window?.title = fileName
    }

    /// A window opened to the empty state must not outlive the document window
    /// that replaces it.
    private func closePlaceholderWindows() {
        for window in NSApp.windows {
            guard let controller = window.windowController as? PDFWindowController,
                  controller !== self,
                  !controller.presentsDocument else { continue }
            controller.close()
        }
    }

    @objc func focusSearch(_ sender: Any?) {
        searchItem?.beginSearchInteraction()
    }

    private func configureToolbar() {
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        toolbar.allowsUserCustomization = false
        window?.toolbar = toolbar

        pageField.alignment = .center
        pageField.controlSize = .small
        pageField.translatesAutoresizingMaskIntoConstraints = false
        pageField.widthAnchor.constraint(equalToConstant: 44).isActive = true
        pageField.target = self
        pageField.action = #selector(pageFieldChanged(_:))
        pageField.isEnabled = false

        pageCountLabel.controlSize = .small
        pageCountLabel.textColor = .secondaryLabelColor
    }

    // MARK: - Toolbar delegate

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [
            .openPDF,
            .space,
            .previousPage,
            .page,
            .nextPage,
            .zoomOut,
            .zoomIn,
            .fitWidth,
            .flexibleSpace,
            .pdfSearch,
            .settings,
            .language,
            .askAI,
        ]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }

    func toolbar(
        _ toolbar: NSToolbar,
        itemForItemIdentifier itemIdentifier: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar flag: Bool
    ) -> NSToolbarItem? {
        switch itemIdentifier {
        case .openPDF:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.open"), symbol: "folder",
                action: #selector(openDocument(_:))
            )
        case .previousPage:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.previous"), symbol: "chevron.left",
                action: #selector(previousPage(_:))
            )
        case .nextPage:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.next"), symbol: "chevron.right",
                action: #selector(nextPage(_:))
            )
        case .zoomOut:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.zoomOut"), symbol: "minus.magnifyingglass",
                action: #selector(zoomOut(_:))
            )
        case .zoomIn:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.zoomIn"), symbol: "plus.magnifyingglass",
                action: #selector(zoomIn(_:))
            )
        case .fitWidth:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.fitWidth"), symbol: "arrow.left.and.right",
                action: #selector(fitWidth(_:))
            )
        case .settings:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.settings"), symbol: "gearshape",
                action: #selector(openSettings(_:))
            )
        case .askAI:
            return makeItem(
                itemIdentifier, label: L10n.t("toolbar.askAI"), symbol: "sparkles",
                action: #selector(toggleSidebar(_:))
            )
        case .language:
            return makeLanguageItem(itemIdentifier)
        case .page:
            let item = NSToolbarItem(itemIdentifier: itemIdentifier)
            item.label = L10n.t("toolbar.page")
            let stack = NSStackView(views: [pageField, pageCountLabel])
            stack.orientation = .horizontal
            stack.spacing = 4
            stack.edgeInsets = NSEdgeInsets(top: 0, left: 2, bottom: 0, right: 2)
            item.view = stack
            return item
        case .pdfSearch:
            let item = NSSearchToolbarItem(itemIdentifier: itemIdentifier)
            item.label = L10n.t("toolbar.search")
            item.preferredWidthForSearchField = 300
            item.searchField.placeholderString = L10n.t("toolbar.searchPlaceholder")
            item.searchField.sendsSearchStringImmediately = true
            item.searchField.delegate = self
            item.searchField.isEnabled = pageCount > 0
            item.isEnabled = pageCount > 0
            searchItem = item
            return item
        default:
            return nil
        }
    }

    func validateToolbarItem(_ item: NSToolbarItem) -> Bool {
        switch item.itemIdentifier {
        case .previousPage, .page, .nextPage, .zoomOut, .zoomIn, .fitWidth, .pdfSearch:
            return pageCount > 0
        default:
            return true
        }
    }

    private func makeLanguageItem(_ identifier: NSToolbarItem.Identifier) -> NSToolbarItem {
        let control = NSSegmentedControl(
            labels: ["EN", "ID"],
            trackingMode: .selectOne,
            target: self,
            action: #selector(languageChanged(_:))
        )
        control.controlSize = .small
        control.selectedSegment = L10n.language == "id" ? 1 : 0
        languageControl = control
        let item = NSToolbarItem(itemIdentifier: identifier)
        item.label = L10n.t("toolbar.language")
        item.toolTip = item.label
        item.view = control
        return item
    }

    private func makeItem(
        _ identifier: NSToolbarItem.Identifier,
        label: String,
        symbol: String,
        action: Selector
    ) -> NSToolbarItem {
        let item = NSToolbarItem(itemIdentifier: identifier)
        item.label = label
        item.toolTip = label
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)
        item.target = self
        item.action = action
        return item
    }

    /// Re-labels the already-inserted toolbar items and asks the page to
    /// switch language too, so every open window matches.
    func applyLanguage() {
        for item in toolbar.items {
            if let key = labelKeys[item.itemIdentifier] {
                item.label = L10n.t(key)
                item.toolTip = item.label
            }
        }
        pageCountLabel.stringValue = "\(L10n.t("toolbar.of")) \(pageCount)"
        languageControl?.selectedSegment = L10n.language == "id" ? 1 : 0
        searchItem?.searchField.placeholderString = L10n.t("toolbar.searchPlaceholder")
        let preference = L10n.preference.rawValue
        run("window.pdfPreview.setLanguagePreference(\(JavaScript.string(preference)))")
    }

    private var labelKeys: [NSToolbarItem.Identifier: String] {
        [
            .openPDF: "toolbar.open",
            .previousPage: "toolbar.previous",
            .nextPage: "toolbar.next",
            .zoomOut: "toolbar.zoomOut",
            .zoomIn: "toolbar.zoomIn",
            .fitWidth: "toolbar.fitWidth",
            .settings: "toolbar.settings",
            .askAI: "toolbar.askAI",
            .page: "toolbar.page",
            .pdfSearch: "toolbar.search",
            .language: "toolbar.language",
        ]
    }

    // MARK: - Actions

    @objc private func openDocument(_ sender: Any?) {
        NSDocumentController.shared.openDocument(sender)
        // Opening from the empty state leaves this placeholder behind; the
        // document has its own window now.
        if !presentsDocument, !NSDocumentController.shared.documents.isEmpty {
            close()
        }
    }

    @objc private func previousPage(_ sender: Any?) {
        run("window.pdfPreview.previousPage()")
    }

    @objc private func nextPage(_ sender: Any?) {
        run("window.pdfPreview.nextPage()")
    }

    @objc private func pageFieldChanged(_ sender: NSTextField) {
        run("window.pdfPreview.goToPage(\(sender.integerValue))")
        window?.makeFirstResponder(viewerController.view)
    }

    @objc func zoomOut(_ sender: Any?) {
        run("window.pdfPreview.zoomOut()")
    }

    @objc func zoomIn(_ sender: Any?) {
        run("window.pdfPreview.zoomIn()")
    }

    @objc func actualSize(_ sender: Any?) {
        run("window.pdfPreview.actualSize()")
    }

    @objc func fitWidth(_ sender: Any?) {
        run("window.pdfPreview.fitToWidth()")
    }

    @objc func printDocument(_ sender: Any?) {
        guard let document = document as? PDFDocument,
              let data = document.pdfData,
              let pdf = PDFKit.PDFDocument(data: data) else { return }
        let info = (NSPrintInfo.shared.copy() as? NSPrintInfo) ?? NSPrintInfo.shared
        info.horizontalPagination = .fit
        info.verticalPagination = .fit
        info.isHorizontallyCentered = true
        info.isVerticallyCentered = true
        let view = PDFView()
        view.document = pdf
        view.print(with: info, autoRotate: true)
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.action {
        case #selector(printDocument(_:)):
            return (document as? PDFDocument)?.pdfData != nil
        case #selector(zoomIn(_:)), #selector(zoomOut(_:)), #selector(actualSize(_:)),
             #selector(fitWidth(_:)):
            return pageCount > 0
        default:
            return true
        }
    }

    @objc private func languageChanged(_ sender: NSSegmentedControl) {
        // Picking a side pins that language; System stays available in Settings.
        L10n.setPreference(sender.selectedSegment == 1 ? "id" : "en")
    }

    @objc private func openSettings(_ sender: Any?) {
        run("window.pdfPreview.openSettings()")
    }

    @objc private func toggleSidebar(_ sender: Any?) {
        run("window.pdfPreview.toggleSidebar()")
    }

    // MARK: - Search

    func controlTextDidChange(_ notification: Notification) {
        guard let field = notification.object as? NSSearchField,
              field === searchItem?.searchField else { return }
        lastQuery = field.stringValue
        search(lastQuery)
    }

    func control(
        _ control: NSControl,
        textView: NSTextView,
        doCommandBy commandSelector: Selector
    ) -> Bool {
        guard control === searchItem?.searchField else { return false }
        guard commandSelector == #selector(NSResponder.insertNewline(_:)) else { return false }
        navigateSearch(backwards: NSEvent.modifierFlags.contains(.shift))
        return true
    }

    private func search(_ query: String) {
        guard !query.isEmpty else {
            run("window.pdfPreview.clearFind()")
            return
        }
        run("window.pdfPreview.find(\(JavaScript.string(query)))")
    }

    private func navigateSearch(backwards: Bool) {
        guard !lastQuery.isEmpty else { return }
        run(backwards ? "window.pdfPreview.findPrevious()" : "window.pdfPreview.findNext()")
    }

    // MARK: - Viewer state

    private func apply(_ state: PDFViewerState) {
        let documentChanged = state.pageCount != pageCount
        pageCount = state.pageCount
        pageField.stringValue = String(state.pageNumber)
        pageField.isEnabled = state.pageCount > 0
        pageCountLabel.stringValue = "\(L10n.t("toolbar.of")) \(state.pageCount)"
        searchItem?.isEnabled = state.pageCount > 0
        searchItem?.searchField.isEnabled = state.pageCount > 0

        let zoomChanged = abs(state.zoom - zoom) > 0.001
        zoom = state.zoom
        if documentChanged {
            // New document: the old highlights and query are gone with its pages.
            lastQuery = ""
            searchItem?.searchField.stringValue = ""
        } else if zoomChanged, !lastQuery.isEmpty {
            // Re-rendering at a new zoom replaces the text layer and its highlights.
            search(lastQuery)
        }
    }

    private func run(_ script: String, completion: ((Any?) -> Void)? = nil) {
        viewerController.runJavaScript(script, completion: completion)
    }
}

enum JavaScript {
    static func string(_ value: String) -> String {
        let escaped = value
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
            .replacingOccurrences(of: "\n", with: "\\n")
            .replacingOccurrences(of: "\r", with: "\\r")
        return "\"\(escaped)\""
    }
}
