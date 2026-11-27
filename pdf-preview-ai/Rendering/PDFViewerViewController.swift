import Cocoa
import PDFKit
import UniformTypeIdentifiers
@preconcurrency import WebKit

struct PDFViewerState {
    var pageNumber: Int
    var pageCount: Int
    var zoom: Double
}

@MainActor
final class ViewerStateBridge: NSObject, WKScriptMessageHandler {
    var onState: ((PDFViewerState) -> Void)?

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard let body = message.body as? [String: Any] else { return }
        onState?(
            PDFViewerState(
                pageNumber: body["pageNumber"] as? Int ?? 1,
                pageCount: body["pageCount"] as? Int ?? 0,
                zoom: body["zoom"] as? Double ?? 1
            )
        )
    }
}

@MainActor
final class PDFLanguageBridge: NSObject, WKScriptMessageHandler {
    var onChange: ((String) -> Void)?

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard let body = message.body as? [String: Any],
              let preference = body["preference"] as? String else { return }
        onChange?(preference)
    }
}

@MainActor
final class PDFDocumentsBridge: NSObject, WKScriptMessageHandler {
    var onList: (() -> Void)?
    var onText: ((String) -> Void)?

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }
        switch action {
        case "list":
            onList?()
        case "text":
            if let id = body["id"] as? String {
                onText?(id)
            }
        default:
            break
        }
    }
}

@MainActor
final class PDFChooseFileBridge: NSObject, WKScriptMessageHandler {
    var onChoose: (() -> Void)?

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        onChoose?()
    }
}

final class PDFViewerViewController: NSViewController, WKUIDelegate {
    private let schemeHandler = PDFResourceSchemeHandler()
    private let aiTransport = AITransport()
    private let stateBridge = ViewerStateBridge()
    private let chooseFileBridge = PDFChooseFileBridge()
    private let languageBridge = PDFLanguageBridge()
    private let documentsBridge = PDFDocumentsBridge()
    private var webView: WKWebView!
    private var documentName: String?
    var currentFilePath: String?
    var onStateChange: ((PDFViewerState) -> Void)?

    override func loadView() {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(schemeHandler, forURLScheme: "pdf-preview")
        configuration.userContentController.add(aiTransport, name: "aiTransport")
        configuration.userContentController.add(stateBridge, name: "viewerState")
        configuration.userContentController.add(chooseFileBridge, name: "chooseFile")
        configuration.userContentController.add(languageBridge, name: "language")
        configuration.userContentController.add(documentsBridge, name: "documents")
        stateBridge.onState = { [weak self] state in
            self?.onStateChange?(state)
        }
        chooseFileBridge.onChoose = { [weak self] in
            self?.chooseFile()
        }
        languageBridge.onChange = { preference in
            L10n.setPreference(preference)
        }
        documentsBridge.onList = { [weak self] in
            self?.sendOpenDocuments()
        }
        documentsBridge.onText = { [weak self] id in
            self?.sendDocumentText(id)
        }

        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.uiDelegate = self
        aiTransport.webView = webView
        webView.translatesAutoresizingMaskIntoConstraints = false

        let container = NSView()
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
        ])
        view = container
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        loadViewer()
    }

    func display(data: Data, fileName: String) {
        documentName = fileName
        schemeHandler.setDocumentData(data)
        if isViewLoaded {
            loadViewer()
        }
    }

    func runJavaScript(_ script: String, completion: ((Any?) -> Void)? = nil) {
        guard isViewLoaded else {
            completion?(nil)
            return
        }
        webView.evaluateJavaScript(script) { result, _ in
            completion?(result)
        }
    }

    private func loadViewer() {
        var components = URLComponents(string: "pdf-preview://app/index.html")
        if let documentName {
            components?.queryItems = [URLQueryItem(name: "name", value: documentName)]
        }
        guard let url = components?.url else { return }
        webView.load(URLRequest(url: url))
    }

    // WKWebView shows no file picker without this: the composer's + is a file input.
    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.image, .pdf]
        panel.begin { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    private func sendOpenDocuments() {
        let items = NSDocumentController.shared.documents.compactMap {
            document -> [String: Any]? in
            guard let document = document as? PDFDocument,
                  document.pdfData != nil else { return nil }
            let path = document.fileURL?.path
            let name = document.fileURL?.lastPathComponent ?? document.displayName
            return [
                "id": path ?? name,
                "name": name,
                "current": path != nil && path == currentFilePath,
            ]
        }
        guard let data = try? JSONSerialization.data(withJSONObject: items),
              let json = String(data: data, encoding: .utf8) else { return }
        runJavaScript("window.pdfPreview.setOpenDocuments(\(json))")
    }

    private func sendDocumentText(_ id: String) {
        let documents = NSDocumentController.shared.documents.compactMap { $0 as? PDFDocument }
        guard let document = documents.first(where: {
            ($0.fileURL?.path ?? $0.displayName) == id
        }), let data = document.pdfData else {
            runJavaScript("window.pdfPreview.receiveDocumentText(\(JavaScript.string(id)), null, 0, false)")
            return
        }
        Task.detached(priority: .userInitiated) { [weak self] in
            let extracted = PDFViewerViewController.extractDocument(data)
            await MainActor.run {
                self?.runJavaScript(
                    "window.pdfPreview.receiveDocumentText(\(JavaScript.string(id)), \(JavaScript.string(extracted.text)), \(extracted.pages), \(extracted.truncated ? "true" : "false"))"
                )
            }
        }
    }

    private struct ExtractedText: Sendable {
        let text: String
        let pages: Int
        let truncated: Bool
    }

    nonisolated private static func extractDocument(
        _ data: Data,
        limit: Int = 60_000
    ) -> ExtractedText {
        guard let pdf = PDFKit.PDFDocument(data: data) else {
            return ExtractedText(text: "", pages: 0, truncated: false)
        }
        var parts: [String] = []
        var length = 0
        var truncated = false
        for index in 0..<pdf.pageCount {
            guard let pageText = pdf.page(at: index)?.string?
                .trimmingCharacters(in: .whitespacesAndNewlines),
                !pageText.isEmpty else { continue }
            let chunk = "--- Page \(index + 1) ---\n\(pageText)\n\n"
            if length + chunk.count > limit {
                let room = limit - length
                if room > 0 {
                    parts.append(String(chunk.prefix(room)))
                }
                truncated = true
                break
            }
            parts.append(chunk)
            length += chunk.count
        }
        return ExtractedText(
            text: parts.joined().trimmingCharacters(in: .whitespacesAndNewlines),
            pages: pdf.pageCount,
            truncated: truncated
        )
    }

    private func chooseFile() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            NSDocumentController.shared.openDocument(withContentsOf: url, display: true) { _, _, error in
                if let error {
                    NSApp.presentError(error)
                }
            }
        }
    }

    isolated deinit {
        webView?.configuration.userContentController.removeScriptMessageHandler(
            forName: "aiTransport"
        )
        webView?.configuration.userContentController.removeScriptMessageHandler(
            forName: "documents"
        )
        webView?.configuration.userContentController.removeScriptMessageHandler(
            forName: "chooseFile"
        )
        webView?.configuration.userContentController.removeScriptMessageHandler(
            forName: "language"
        )
    }
}
