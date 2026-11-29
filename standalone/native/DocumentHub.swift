import AppKit
import PDFKit
import UniformTypeIdentifiers
import WebKit

@MainActor final class DocumentHub {
    struct Document {
        let id = UUID().uuidString
        let url: URL
        let data: Data
        let pdf: PDFDocument
    }
    private(set) var documents: [String: Document] = [:]
    private(set) var windows: [ReaderWindow] = []
    var menusChanged: (() -> Void)?

    func list(current: String?) -> [[String: Any]] {
        documents.values.sorted { $0.id < $1.id }.map {
            ["id": $0.id, "name": $0.url.lastPathComponent, "current": $0.id == current]
        }
    }

    func text(for id: String) -> (text: String?, pages: Int, truncated: Bool) {
        guard let document = documents[id], !document.pdf.isLocked else { return (nil, 0, false) }
        let text = document.pdf.string ?? ""
        let capped = String(text.prefix(60_000))
        return (capped, document.pdf.pageCount, text.count > 60_000)
    }

    /// Brings an already-open document forward for the library panel.
    func activate(_ id: String) {
        guard let reader = windows.first(where: { $0.documentID == id }) else { return }
        reader.window?.makeKeyAndOrderFront(nil)
    }

    @discardableResult func newWindow(document: Document? = nil, show: Bool = true,
                                     viewerRoot: URL? = nil, dataStore: WKWebsiteDataStore = .default()) -> ReaderWindow {
        if let document { documents[document.id] = document }
        let reader = ReaderWindow(hub: self, document: document, viewerRoot: viewerRoot, dataStore: dataStore)
        windows.append(reader)
        if show { reader.showWindow(nil) }
        refresh()
        return reader
    }

    func remove(_ reader: ReaderWindow) {
        if let id = reader.documentID { documents.removeValue(forKey: id) }
        windows.removeAll { $0 === reader }
        refresh()
    }

    func refresh() { for reader in windows { reader.bridge.refreshDocuments() } }

    func chooseFile() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        panel.begin { [weak self] response in
            guard response == .OK else { return }
            for url in panel.urls { self?.open(url) }
        }
    }

    func read(_ url: URL) throws -> Document {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        let data = try Data(contentsOf: url)
        guard HostPolicy.validPDF(data), let pdf = PDFDocument(data: data) else {
            throw NSError(domain: "PDFPreview", code: 1, userInfo: [NSLocalizedDescriptionKey:
                Language.text("This PDF could not be opened.", "PDF ini tidak dapat dibuka.")])
        }
        return Document(url: url, data: data, pdf: pdf)
    }

    func open(_ url: URL, show: Bool = true) {
        do {
            let document = try read(url)
            let existing = windows.first { $0.window?.isKeyWindow == true }
            let reader = newWindow(document: document, show: false)
            if let existing, let window = reader.window { existing.window?.addTabbedWindow(window, ordered: .above) }
            if show { reader.showWindow(nil) }
            NSDocumentController.shared.noteNewRecentDocumentURL(url)
            menusChanged?()
        } catch {
            let alert = NSAlert(error: error)
            if let window = windows.first?.window { alert.beginSheetModal(for: window) }
            else { alert.runModal() }
        }
    }
}
