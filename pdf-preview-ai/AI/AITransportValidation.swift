import Foundation

enum AITransportValidation {
    nonisolated static func isAllowed(_ url: URL) -> Bool {
        url.scheme == "http" || url.scheme == "https"
    }

    nonisolated static func isAllowedBody(_ data: Data) -> Bool {
        // Images travel as base64 data URLs, so a request can exceed the old
        // text-only ceiling; the cap still bounds what the bridge will send.
        data.count <= 8_388_608
    }
}
