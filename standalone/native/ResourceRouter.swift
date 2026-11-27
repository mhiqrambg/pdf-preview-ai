import WebKit

@MainActor final class ResourceRouter: NSObject, WKURLSchemeHandler {
    var documentData: Data?
    var root: URL
    private var closed = false
    private var tasks: [ObjectIdentifier: any WKURLSchemeTask] = [:]

    init(root: URL) { self.root = root }

    func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        guard !closed, let url = urlSchemeTask.request.url else { return }
        let id = ObjectIdentifier(urlSchemeTask)
        tasks[id] = urlSchemeTask
        let path = HostPolicy.resourcePath(for: url)
        let data: Data?
        if path == "current.pdf" { data = documentData }
        else if let path { data = try? Data(contentsOf: root.appendingPathComponent(path)) }
        else { data = nil }
        let status = data == nil ? 404 : 200
        let mime: String
        switch path?.split(separator: ".").last {
        case "html": mime = "text/html"
        case "js", "mjs": mime = "text/javascript"
        case "css": mime = "text/css"
        case "png": mime = "image/png"
        default: mime = "application/pdf"
        }
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": mime, "Content-Length": String(data?.count ?? 0)]) else { return }
        urlSchemeTask.didReceive(response)
        guard tasks[id] != nil, !closed else { return }
        if let data { urlSchemeTask.didReceive(data) }
        guard tasks.removeValue(forKey: id) != nil, !closed else { return }
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        tasks.removeValue(forKey: ObjectIdentifier(urlSchemeTask))
    }

    func close() { closed = true; tasks.removeAll(); documentData = nil }
}
