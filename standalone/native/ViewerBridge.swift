import Foundation
import CoreFoundation
import WebKit

enum BridgeInput {
    static func number(_ value: Any?) -> Double? {
        guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
              n.doubleValue.isFinite else { return nil }
        return n.doubleValue
    }

    static func state(_ body: [String: Any]) -> (page: Int, count: Int, zoom: Double)? {
        guard let page = number(body["pageNumber"]), let count = number(body["pageCount"]),
              let zoom = number(body["zoom"]), page >= 1, count >= 0,
              page.rounded() == page, count.rounded() == count,
              count < Double(Int.max), page < Double(Int.max), zoom > 0,
              count == 0 ? page == 1 : page <= count else { return nil }
        return (Int(page), Int(count), zoom)
    }

    static func headers(_ value: Any?) -> [String: String]? {
        guard let input = value as? [String: Any] else { return nil }
        let token = CharacterSet(charactersIn: "!#$%&'*+-.^_`|~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
        let reserved: Set<String> = ["host", "content-length", "transfer-encoding", "connection",
            "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection",
            "te", "trailer", "upgrade", "expect"]
        var seen = Set<String>()
        var result: [String: String] = [:]
        for (name, raw) in input {
            guard !name.isEmpty, name.unicodeScalars.allSatisfy({ token.contains($0) }),
                  !reserved.contains(name.lowercased()), seen.insert(name.lowercased()).inserted,
                  let value = raw as? String,
                  !value.unicodeScalars.contains(where: {
                      CharacterSet.controlCharacters.contains($0) && $0.value != 9
                  }) else { return nil }
            result[name] = value
        }
        return result
    }

    static func request(_ body: [String: Any]) -> URLRequest? {
        guard let raw = body["url"] as? String, let url = URL(string: raw),
              let method = body["method"] as? String, let headers = headers(body["headers"]),
              body["body"] == nil || body["body"] is String else { return nil }
        let data = (body["body"] as? String).map { Data($0.utf8) }
        guard HostPolicy.validRequest(url: url, method: method, body: data) else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.allHTTPHeaderFields = headers
        request.httpBody = data
        return request
    }
}

@MainActor final class ViewerBridge: NSObject, WKScriptMessageHandler {
    static let handlers = ["viewerState", "findState", "chooseFile", "documents", "language", "aiTransport"]
    weak var webView: WKWebView?
    weak var hub: DocumentHub?
    var documentID: String?
    var chooseFile: (() -> Void)?
    var stateChanged: (((page: Int, count: Int, zoom: Double)) -> Void)?
    var findAvailabilityChanged: ((Bool) -> Void)?
    var languageChanged: ((String, String) -> Void)?
    private(set) var streams: [String: HTTPStream] = [:]
    private(set) var closed = false

    func attach(_ view: WKWebView) {
        webView = view
        for name in Self.handlers { view.configuration.userContentController.add(self, name: name) }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        handle(message.name, body: message.body, url: message.frameInfo.request.url, mainFrame: message.frameInfo.isMainFrame)
    }

    func handle(_ name: String, body raw: Any, url: URL?, mainFrame: Bool) {
        guard !closed, HostPolicy.acceptsFrame(url: url, isMainFrame: mainFrame),
              let body = raw as? [String: Any] else { return }
        switch name {
        case "chooseFile":
            guard body.isEmpty else { return }
            chooseFile?()
        case "viewerState":
            if let state = BridgeInput.state(body) { stateChanged?(state) }
        case "findState":
            if let matches = body["matches"] as? Int, matches >= 0 {
                findAvailabilityChanged?(matches > 1)
            }
        case "language":
            guard let preference = body["preference"] as? String,
                  ["system", "en", "id"].contains(preference),
                  let language = body["language"] as? String, ["en", "id"].contains(language) else { return }
            languageChanged?(preference, language)
        case "documents":
            if body["action"] as? String == "list" { refreshDocuments() }
            else if body["action"] as? String == "activate", let id = body["id"] as? String, !id.isEmpty {
                hub?.activate(id)
            }
            else if body["action"] as? String == "text", let id = body["id"] as? String, !id.isEmpty {
                let result = hub?.text(for: id)
                call("receiveDocumentText", [id, result?.text as Any? ?? NSNull(), result?.pages ?? 0, result?.truncated ?? false])
            }
        case "aiTransport":
            guard let id = body["id"] as? String, !id.isEmpty else { return }
            if body["type"] as? String == "cancel" { streams.removeValue(forKey: id)?.cancel(); return }
            guard body["type"] as? String == "start", streams[id] == nil else { return }
            guard let request = BridgeInput.request(body) else {
                receive(["type": "error", "id": id, "message": Language.text("Invalid request.", "Permintaan tidak valid.")])
                return
            }
            let stream = HTTPStream(id: id) { [weak self] event, terminal in
                guard let self, !self.closed, self.streams[id] != nil else { return }
                self.receive(event)
                if terminal { self.streams.removeValue(forKey: id) }
            }
            streams[id] = stream
            stream.start(request)
        default: break
        }
    }

    func call(_ method: String, _ values: [Any] = []) {
        guard !closed else { return }
        webView?.callAsyncJavaScript("window.pdfPreview?.[method]?.(...values);",
            arguments: ["method": method, "values": values], in: nil, in: .page, completionHandler: nil)
    }

    func receive(_ message: [String: Any]) {
        guard !closed else { return }
        webView?.callAsyncJavaScript("window.pdfPreviewHost?.receive(message);",
            arguments: ["message": message], in: nil, in: .page, completionHandler: nil)
    }

    func refreshDocuments() { call("setOpenDocuments", [hub?.list(current: documentID) ?? []]) }

    func close() {
        guard !closed else { return }
        closed = true
        for stream in streams.values { stream.cancel() }
        streams.removeAll()
        for name in Self.handlers { webView?.configuration.userContentController.removeScriptMessageHandler(forName: name) }
        webView = nil
        chooseFile = nil
        stateChanged = nil
        findAvailabilityChanged = nil
        languageChanged = nil
    }
}
