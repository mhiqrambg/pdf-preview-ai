import Foundation
import XCTest
@testable import HostPolicy

final class HostPolicyTests: XCTestCase {
    private func url(_ value: String) -> URL {
        URL(string: value)!
    }

    func testExplicitResources() {
        let paths = [
            "index.html", "pdf-viewer.js", "pdf-viewer.css",
            "pdf.worker.min.mjs", "assets/empty-document.png", "current.pdf",
        ]
        for path in paths {
            XCTAssertEqual(HostPolicy.resourcePath(for: url("pdf-preview://app/\(path)")), path)
        }
        XCTAssertEqual(HostPolicy.resourcePath(for: url("pdf-preview://app/")), "index.html")
        XCTAssertEqual(
            HostPolicy.resourcePath(for: url("pdf-preview://app/index.html?name=A%20B.pdf&lang=id")),
            "index.html"
        )
    }

    func testRejectsForeignResourceOrigins() {
        for value in [
            "https://app/index.html", "file:///index.html", "pdf-preview://evil/index.html",
            "pdf-preview://document/current.pdf", "pdf-preview://app.evil/index.html",
            "pdf-preview://user@app/index.html", "pdf-preview://app:80/index.html",
            "pdf-preview://app:/index.html",
        ] {
            XCTAssertNil(HostPolicy.resourcePath(for: url(value)), value)
        }
    }

    func testRejectsUnknownResources() {
        for path in [
            "secret.txt", "assets/secret.png", "assets/", "etc/passwd",
            "index.html/extra", "//index.html", "INDEX.HTML", "assets/empty-document.png/",
        ] {
            XCTAssertNil(HostPolicy.resourcePath(for: url("pdf-preview://app/\(path)")), path)
        }
    }

    func testRejectsTraversalAndAllEncodedPathAliases() {
        for path in [
            "../index.html", "./index.html", "assets/../index.html", "%2e%2e/index.html",
            "%2E%2E%2Findex.html", "%252e%252e/index.html", "%25252e%25252e/index.html",
            "assets%2fempty-document.png", "%69ndex.html", "%2569ndex.html",
            "assets\\..\\index.html", "index.html%00", "index.html%3fignored",
            "%", "%GG", "%c0%ae%c0%ae/index.html",
        ] {
            XCTAssertNil(HostPolicy.resourcePath(for: url("pdf-preview://app/\(path)")), path)
        }
    }

    func testTrustedMainFrameOnly() {
        for value in [
            "pdf-preview://app/", "pdf-preview://app/index.html?name=Paper.pdf&lang=en",
        ] {
            XCTAssertTrue(HostPolicy.acceptsFrame(url: url(value), isMainFrame: true))
            XCTAssertFalse(HostPolicy.acceptsFrame(url: url(value), isMainFrame: false))
        }
        XCTAssertFalse(HostPolicy.acceptsFrame(url: nil, isMainFrame: true))
        for value in [
            "https://app/index.html", "pdf-preview://evil/index.html",
            "pdf-preview://app/pdf-viewer.js", "pdf-preview://app/current.pdf",
            "pdf-preview://user@app/index.html", "pdf-preview://app:80/index.html",
            "pdf-preview://app/../index.html", "about:blank",
        ] {
            XCTAssertFalse(HostPolicy.acceptsFrame(url: url(value), isMainFrame: true), value)
        }
    }

    func testValidPDFHeaders() {
        for version in ["1.0", "1.7", "2.0"] {
            for ending in ["\n", "\r", "\r\n"] {
                XCTAssertTrue(HostPolicy.validPDF(Data("%PDF-\(version)\(ending)body".utf8)))
            }
        }
    }

    func testRejectsInvalidPDFHeaders() {
        for value in [
            "", "%PDF-", "%PDF-1.7", "%PDF-1.7evil", "%PDF-9.9\n",
            "%PDF-1.8\n", "%PDF-2.1\n", "prefix%PDF-1.7\n", "%pdf-1.7\n", "<html/>",
        ] {
            XCTAssertFalse(HostPolicy.validPDF(Data(value.utf8)), value)
        }
        XCTAssertFalse(HostPolicy.validPDF(Data([0xff, 0x00, 0x01])))
    }

    func testAcceptsHTTPSEndpointsIncludingLocalServers() {
        for value in [
            "https://api.example.com/v1/chat/completions",
            "http://localhost:1234/v1/chat/completions",
            "http://127.0.0.1:8080/v1/models", "http://[::1]:8080/v1/models",
            "https://api.example.com/v1/models?limit=2",
        ] {
            XCTAssertTrue(HostPolicy.validRequest(url: url(value), method: "GET", body: nil), value)
            XCTAssertTrue(HostPolicy.validRequest(
                url: url(value), method: "POST", body: Data("{}".utf8)
            ), value)
        }
    }

    func testRejectsInvalidRequestURLs() {
        for value in [
            "file:///etc/passwd", "ftp://example.com/file", "data:text/plain,hello",
            "pdf-preview://app/current.pdf", "/relative", "https:///missing-host",
            "https://user:pass@example.com/", "https://example.com/#fragment",
            "http://localhost:0/", "http://localhost:65536/", "http://localhost:-1/",
            "http://localhost:/", "https://example.com/%0d%0aInjected",
            "https://example.com/%250aInjected", "https://example.com/%25250dInjected",
        ] {
            // Foundation rejects some malformed ports before policy can receive a URL.
            if let endpoint = URL(string: value) {
                XCTAssertFalse(HostPolicy.validRequest(
                    url: endpoint, method: "POST", body: nil
                ), value)
            } else {
                XCTAssertNil(URL(string: value), value)
            }
        }
    }

    func testRejectsUnsupportedOrMalformedMethods() {
        for method in ["", "get", "post", "PUT", "DELETE", "PATCH", "CONNECT", "TRACE",
                       "OPTIONS", "HEAD", " GET", "POST ", "POST\r\nX: yes"] {
            XCTAssertFalse(HostPolicy.validRequest(
                url: url("https://example.com/"), method: method, body: nil
            ), method)
        }
    }

    func testRequestBodyLimitInBytes() {
        let endpoint = url("https://example.com/")
        XCTAssertTrue(HostPolicy.validRequest(
            url: endpoint, method: "POST", body: Data(repeating: 0x61, count: 1_048_576)
        ))
        XCTAssertFalse(HostPolicy.validRequest(
            url: endpoint, method: "POST", body: Data(repeating: 0x61, count: 1_048_577)
        ))
        XCTAssertFalse(HostPolicy.validRequest(
            url: endpoint, method: "POST", body: Data(String(repeating: "é", count: 524_289).utf8)
        ))
    }

    func testRequestBodyMustBeUTF8AndAbsentForGET() {
        let endpoint = url("https://example.com/")
        XCTAssertFalse(HostPolicy.validRequest(
            url: endpoint, method: "POST", body: Data([0xff, 0xfe])
        ))
        XCTAssertFalse(HostPolicy.validRequest(
            url: endpoint, method: "GET", body: Data("{}".utf8)
        ))
        XCTAssertTrue(HostPolicy.validRequest(url: endpoint, method: "POST", body: nil))
        XCTAssertTrue(HostPolicy.validRequest(url: endpoint, method: "POST", body: Data()))
        XCTAssertTrue(HostPolicy.validRequest(url: endpoint, method: "GET", body: Data()))
    }
}
