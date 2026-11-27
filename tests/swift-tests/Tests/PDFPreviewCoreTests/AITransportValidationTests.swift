import Foundation
import XCTest
@testable import PDFPreviewCore

final class AITransportValidationTests: XCTestCase {
    func testAllowsOnlyHTTPAndHTTPSRequests() {
        XCTAssertTrue(AITransportValidation.isAllowed(URL(string: "http://localhost:11434/v1/models")!))
        XCTAssertTrue(AITransportValidation.isAllowed(URL(string: "https://api.example.com/v1/models")!))
        XCTAssertFalse(AITransportValidation.isAllowed(URL(fileURLWithPath: "/etc/passwd")))
        XCTAssertFalse(AITransportValidation.isAllowed(URL(string: "ftp://example.com/file")!))
    }

    func testRejectsOversizedRequestBodies() {
        XCTAssertTrue(AITransportValidation.isAllowedBody(Data(count: 1_000)))
        XCTAssertFalse(AITransportValidation.isAllowedBody(Data(count: 8_388_609)))
    }
}
