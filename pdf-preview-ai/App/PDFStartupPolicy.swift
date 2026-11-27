import Foundation

enum PDFStartupPolicy {
    nonisolated static func shouldShowEmptyWindow(documentCount: Int) -> Bool {
        documentCount == 0
    }
}
