import Foundation

enum HostPolicy {
    static func resourcePath(for url: URL) -> String? {
        guard url.absoluteString.hasPrefix("pdf-preview://app/"),
              let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme == "pdf-preview", parts.host == "app",
              parts.user == nil, parts.password == nil, parts.port == nil,
              parts.fragment == nil else { return nil }

        // Match the encoded spelling, never a normalized or repeatedly decoded path.
        switch parts.percentEncodedPath {
        case "/", "/index.html": return "index.html"
        case "/pdf-viewer.js": return "pdf-viewer.js"
        case "/pdf-viewer.css": return "pdf-viewer.css"
        case "/pdf.worker.min.mjs": return "pdf.worker.min.mjs"
        case "/assets/empty-document.png": return "assets/empty-document.png"
        case "/current.pdf": return "current.pdf"
        default: return nil
        }
    }

    static func acceptsFrame(url: URL?, isMainFrame: Bool) -> Bool {
        guard isMainFrame, let url else { return false }
        return resourcePath(for: url) == "index.html"
    }

    static func validPDF(_ data: Data) -> Bool {
        let header = Array(data.prefix(9))
        guard header.count == 9,
              header.prefix(5).elementsEqual("%PDF-".utf8),
              header[6] == 0x2e,
              header[8] == 0x0a || header[8] == 0x0d else { return false }
        return (header[5] == 0x31 && (0x30...0x37).contains(header[7]))
            || (header[5] == 0x32 && header[7] == 0x30)
    }

    static func validRequest(url: URL, method: String, body: Data?) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme == "http" || parts.scheme == "https",
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil, parts.fragment == nil,
              method == "GET" || method == "POST" else { return false }
        if let port = parts.port, !(1...65535).contains(port) { return false }
        guard let authority = url.absoluteString.split(separator: "/", omittingEmptySubsequences: false)
            .dropFirst(2).first, !authority.hasSuffix(":") else { return false }

        var spelling = url.absoluteString
        while true {
            guard !spelling.unicodeScalars.contains(where: {
                CharacterSet.controlCharacters.contains($0)
            }) else { return false }
            guard spelling.contains("%") else { break }
            guard let decoded = spelling.removingPercentEncoding else { return false }
            if decoded == spelling { break }
            spelling = decoded
        }
        if let body {
            guard body.count <= 1_048_576,
                  String(data: body, encoding: .utf8) != nil,
                  method != "GET" || body.isEmpty else { return false }
        }
        return true
    }
}
