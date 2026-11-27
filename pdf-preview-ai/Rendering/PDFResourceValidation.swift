import Foundation

enum PDFResourceValidation {
    private nonisolated static let viewerAssets: Set<String> = [
        "index.html",
        "pdf-viewer.js",
        "pdf-viewer.css",
        "pdf.worker.min.mjs",
        "assets/empty-document.png",
    ]

    nonisolated static func isPDF(_ data: Data) -> Bool {
        data.starts(with: Data("%PDF-".utf8))
    }

    nonisolated static func viewerAssetPath(for path: String) -> String? {
        guard let decoded = path.removingPercentEncoding else { return nil }
        let asset = decoded.drop(while: { $0 == "/" })
        return viewerAssets.contains(String(asset)) ? String(asset) : nil
    }
}
