import XCTest
@testable import PDFPreviewCore

@MainActor
final class LocalizationTests: XCTestCase {
    func testToolbarLabelsFollowTheChosenLanguage() {
        let previous = UserDefaults.standard.string(forKey: "AppLanguagePreference")
        defer { UserDefaults.standard.set(previous, forKey: "AppLanguagePreference") }

        L10n.setPreference("en")
        XCTAssertEqual(L10n.t("toolbar.open"), "Open")
        XCTAssertEqual(L10n.t("menu.file"), "File")

        L10n.setPreference("id")
        XCTAssertEqual(L10n.t("toolbar.open"), "Buka")
        XCTAssertEqual(L10n.t("menu.file"), "Berkas")
    }

    func testUnknownPreferenceFallsBackToTheSystemLanguage() {
        L10n.setPreference("xx")
        XCTAssertEqual(L10n.preference, .system)
        XCTAssertTrue(["en", "id"].contains(L10n.language))
    }
}
