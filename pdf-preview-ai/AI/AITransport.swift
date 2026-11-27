@preconcurrency import Foundation
@preconcurrency import WebKit

final class AITransport: NSObject, WKScriptMessageHandler, @preconcurrency URLSessionDataDelegate, @preconcurrency URLSessionTaskDelegate {
    weak var webView: WKWebView?

    private var requests: [String: URLSessionDataTask] = [:]
    private var requestIDs: [Int: String] = [:]
    // Chunks must reach the page in the order they arrived; the async JS call
    // suspends, so firing one Task per message lets them overtake each other.
    private var sendChain: Task<Void, Never>?
    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 300
        configuration.timeoutIntervalForResource = 600
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration, delegate: self, delegateQueue: .main)
    }()

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard let payload = message.body as? [String: Any],
              let type = payload["type"] as? String,
              let id = payload["id"] as? String else {
            return
        }

        if type == "cancel" {
            requests.removeValue(forKey: id)?.cancel()
            return
        }
        guard type == "start" else { return }
        startRequest(id: id, payload: payload)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard let id = requestIDs[dataTask.taskIdentifier],
              let response = response as? HTTPURLResponse else {
            completionHandler(.cancel)
            return
        }
        let headers = response.allHeaderFields.reduce(into: [String: String]()) { result, pair in
            guard let key = pair.key as? String else { return }
            result[key] = String(describing: pair.value)
        }
        send([
            "type": "response",
            "id": id,
            "status": response.statusCode,
            "headers": headers,
        ])
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let id = requestIDs[dataTask.taskIdentifier] else { return }
        send([
            "type": "data",
            "id": id,
            "base64": data.base64EncodedString(),
        ])
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didCompleteWithError error: (any Error)?
    ) {
        guard let id = requestIDs.removeValue(forKey: task.taskIdentifier) else { return }
        requests.removeValue(forKey: id)
        if let error {
            send(["type": "error", "id": id, "message": error.localizedDescription])
        } else {
            send(["type": "complete", "id": id])
        }
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(request.url.map(AITransportValidation.isAllowed) == true ? request : nil)
    }

    private func startRequest(id: String, payload: [String: Any]) {
        guard requests[id] == nil,
              let rawURL = payload["url"] as? String,
              let url = URL(string: rawURL),
              AITransportValidation.isAllowed(url) else {
            send(["type": "error", "id": id, "message": "The request URL is not allowed."])
            return
        }

        let method = (payload["method"] as? String ?? "GET").uppercased()
        guard method == "GET" || method == "POST" else {
            send(["type": "error", "id": id, "message": "The request method is not allowed."])
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        if let headers = payload["headers"] as? [String: String] {
            for (name, value) in headers where name.count <= 128 && value.count <= 8_192 {
                request.setValue(value, forHTTPHeaderField: name)
            }
        }
        if let body = payload["body"] as? String {
            let data = Data(body.utf8)
            guard AITransportValidation.isAllowedBody(data) else {
                send(["type": "error", "id": id, "message": "The request body is too large."])
                return
            }
            request.httpBody = data
        }

        let task = session.dataTask(with: request)
        requests[id] = task
        requestIDs[task.taskIdentifier] = id
        task.resume()
    }

    private func send(_ payload: [String: Any]) {
        guard let webView else { return }
        let previous = sendChain
        sendChain = Task { @MainActor in
            await previous?.value
            _ = try? await webView.callAsyncJavaScript(
                "window.pdfPreviewHost.receive(message)",
                arguments: ["message": payload],
                in: nil,
                contentWorld: .page
            )
        }
    }

    // URLSession keeps its delegate alive, so an un-invalidated session would
    // keep every closed window's transport in memory.
    isolated deinit {
        session.invalidateAndCancel()
    }
}
