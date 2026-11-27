import Foundation
import XCTest
@testable import PDFPreviewCore

final class PDFStartupPolicyTests: XCTestCase {
    func testShowsAnEmptyWindowWhenNoPDFIsOpen() {
        XCTAssertTrue(PDFStartupPolicy.shouldShowEmptyWindow(documentCount: 0))
    }

    func testDoesNotShowAnotherEmptyWindowWhenOneIsAlreadyOpen() {
        XCTAssertFalse(PDFStartupPolicy.shouldShowEmptyWindow(documentCount: 1))
    }
}
