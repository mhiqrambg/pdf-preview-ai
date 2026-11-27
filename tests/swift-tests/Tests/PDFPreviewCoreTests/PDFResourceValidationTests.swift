import Foundation
import XCTest
@testable import PDFPreviewCore

final class PDFResourceValidationTests: XCTestCase {
    func testAcceptsPDFHeaderAtStartOfData() {
        let data = Data("%PDF-1.7\n".utf8)

        XCTAssertTrue(PDFResourceValidation.isPDF(data))
    }

    func testRejectsDataWithoutPDFHeader() {
        let data = Data("not a pdf".utf8)

        XCTAssertFalse(PDFResourceValidation.isPDF(data))
    }

    func testAllowsOnlyKnownViewerAssets() {
        XCTAssertEqual(PDFResourceValidation.viewerAssetPath(for: "/index.html"), "index.html")
        XCTAssertEqual(PDFResourceValidation.viewerAssetPath(for: "/pdf-viewer.js"), "pdf-viewer.js")
        XCTAssertEqual(PDFResourceValidation.viewerAssetPath(for: "/pdf-viewer.css"), "pdf-viewer.css")
        XCTAssertEqual(PDFResourceValidation.viewerAssetPath(for: "/pdf.worker.min.mjs"), "pdf.worker.min.mjs")
    }

    func testAllowsTheAssetFolderUsedByTheEmptyState() {
        XCTAssertEqual(
            PDFResourceValidation.viewerAssetPath(for: "/assets/empty-document.png"),
            "assets/empty-document.png"
        )
        XCTAssertNil(PDFResourceValidation.viewerAssetPath(for: "/assets/unknown.png"))
    }

    func testRejectsTraversalAndUnknownViewerAssets() {
        XCTAssertNil(PDFResourceValidation.viewerAssetPath(for: "/../Info.plist"))
        XCTAssertNil(PDFResourceValidation.viewerAssetPath(for: "/%2e%2e/Info.plist"))
        XCTAssertNil(PDFResourceValidation.viewerAssetPath(for: "/unexpected.js"))
    }
}
