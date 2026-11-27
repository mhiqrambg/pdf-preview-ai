import Foundation
import Synchronization
@preconcurrency import WebKit

final class PDFResourceSchemeHandler: NSObject, WKURLSchemeHandler {
    private nonisolated let documentStorage = Mutex<Data?>(nil)

    func setDocumentData(_ data: Data?) {
        documentStorage.withLock { $0 = data }
    }

    nonisolated func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            fail(urlSchemeTask, code: .badURL)
            return
        }

        switch url.host {
        case "app" where url.path == "/current.pdf":
            serveDocument(url: url, task: urlSchemeTask)
        case "app":
            serveViewerAsset(url: url, task: urlSchemeTask)
        case "document":
            serveDocument(url: url, task: urlSchemeTask)
        default:
            fail(urlSchemeTask, code: .unsupportedURL)
        }
    }

    nonisolated func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private nonisolated func serveViewerAsset(url: URL, task: WKURLSchemeTask) {
        guard let asset = PDFResourceValidation.viewerAssetPath(for: url.path),
              // The synchronized Xcode group flattens the bundle into Resources,
              // so an asset requested as assets/x.png lives at the root.
              let fileURL = Bundle.main.url(forResource: asset, withExtension: nil, subdirectory: "PDFViewer")
                ?? Bundle.main.url(forResource: asset, withExtension: nil)
                ?? Bundle.main.url(
                    forResource: (asset as NSString).lastPathComponent,
                    withExtension: nil
                ),
              let data = try? Data(contentsOf: fileURL) else {
            fail(task, code: .fileDoesNotExist)
            return
        }
        respond(to: task, url: url, mimeType: mimeType(for: asset), data: data)
    }

    private nonisolated func serveDocument(url: URL, task: WKURLSchemeTask) {
        guard url.path == "/current.pdf", let data = documentStorage.withLock({ $0 }) else {
            fail(task, code: .fileDoesNotExist)
            return
        }
        respond(to: task, url: url, mimeType: "application/pdf", data: data)
    }

    private nonisolated func respond(
        to task: WKURLSchemeTask,
        url: URL,
        mimeType: String,
        data: Data
    ) {
        // A plain URLResponse reports status 0, which the page reads as a failed
        // request; an HTTPURLResponse gives the viewer a real 200 to check.
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mimeType,
                "Content-Length": String(data.count),
            ]
        ) ?? URLResponse(
            url: url,
            mimeType: mimeType,
            expectedContentLength: data.count,
            textEncodingName: mimeType.hasPrefix("text/") || mimeType == "application/javascript" ? "utf-8" : nil
        )
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private nonisolated func fail(_ task: WKURLSchemeTask, code: URLError.Code) {
        task.didFailWithError(URLError(code))
    }

    private nonisolated func mimeType(for asset: String) -> String {
        switch URL(fileURLWithPath: asset).pathExtension {
        case "html": "text/html"
        case "css": "text/css"
        case "js", "mjs": "application/javascript"
        case "png": "image/png"
        case "jpg", "jpeg": "image/jpeg"
        default: "application/octet-stream"
        }
    }
}
