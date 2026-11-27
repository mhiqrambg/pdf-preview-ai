import Foundation

@MainActor final class HTTPStream: NSObject, URLSessionDataDelegate {
    let id: String
    private var session: URLSession?
    private var task: URLSessionDataTask?
    private var active = true
    private var responded = false
    private let deliver: ([String: Any], Bool) -> Void

    init(id: String, deliver: @escaping ([String: Any], Bool) -> Void) {
        self.id = id
        self.deliver = deliver
    }

    func start(_ request: URLRequest) {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 120
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
        task = session?.dataTask(with: request)
        task?.resume()
    }

    func cancel() {
        active = false
        task?.cancel()
        session?.invalidateAndCancel()
        task = nil
        session = nil
    }

    private func emit(_ message: [String: Any], terminal: Bool = false) {
        guard active else { return }
        var event = message
        event["id"] = id
        if terminal { active = false }
        deliver(event, terminal)
        if terminal { session?.finishTasksAndInvalidate(); task = nil; session = nil }
    }

    nonisolated func urlSession(_ session: URLSession, dataTask: URLSessionDataTask,
                               didReceive response: URLResponse,
                               completionHandler: @escaping @Sendable (URLSession.ResponseDisposition) -> Void) {
        MainActor.assumeIsolated {
            guard active, !responded, let response = response as? HTTPURLResponse else {
                completionHandler(.cancel); return
            }
            responded = true
            var headers: [String: String] = [:]
            for (key, value) in response.allHeaderFields { headers[String(describing: key)] = String(describing: value) }
            emit(["type": "response", "status": response.statusCode, "headers": headers])
            completionHandler(.allow)
        }
    }

    nonisolated func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        MainActor.assumeIsolated {
            guard responded else { return }
            emit(["type": "data", "base64": data.base64EncodedString()])
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        MainActor.assumeIsolated {
            if let error { emit(["type": "error", "message": error.localizedDescription], terminal: true) }
            else if responded { emit(["type": "complete"], terminal: true) }
            else { emit(["type": "error", "message": "No HTTP response."], terminal: true) }
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask,
                               willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                               completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        MainActor.assumeIsolated {
            guard active, let url = request.url,
                  HostPolicy.validRequest(url: url, method: request.httpMethod ?? "", body: request.httpBody) else {
                completionHandler(nil); return
            }
            var next = request
            let old = response.url
            if old?.scheme != url.scheme || old?.host != url.host || old?.port != url.port {
                next.setValue(nil, forHTTPHeaderField: "Authorization")
                next.setValue(nil, forHTTPHeaderField: "Cookie")
            }
            completionHandler(next)
        }
    }
}
