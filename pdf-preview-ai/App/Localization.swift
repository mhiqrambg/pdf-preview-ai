import Foundation

extension Notification.Name {
    static let pdfPreviewLanguageChanged = Notification.Name("PDFPreviewLanguageChanged")
}

enum AppLanguage: String {
    case system
    case en
    case id
}

private let appLanguageDefaultsKey = "AppLanguagePreference"

@MainActor
enum L10n {
    static var preference: AppLanguage {
        AppLanguage(rawValue: UserDefaults.standard.string(forKey: appLanguageDefaultsKey) ?? "")
            ?? .system
    }

    static var language: String {
        switch preference {
        case .en:
            "en"
        case .id:
            "id"
        case .system:
            Locale.preferredLanguages.first?.lowercased().hasPrefix("id") == true ? "id" : "en"
        }
    }

    static func setPreference(_ raw: String) {
        let value = AppLanguage(rawValue: raw) ?? .system
        guard value != preference else { return }
        UserDefaults.standard.set(value.rawValue, forKey: appLanguageDefaultsKey)
        NotificationCenter.default.post(name: .pdfPreviewLanguageChanged, object: nil)
    }

    static func t(_ key: String) -> String {
        table[key]?[language] ?? table[key]?["en"] ?? key
    }

    private static let table: [String: [String: String]] = [
        "menu.about": ["en": "About PDF Preview", "id": "Tentang PDF Preview"],
        "menu.hide": ["en": "Hide PDF Preview", "id": "Sembunyikan PDF Preview"],
        "menu.quit": ["en": "Quit PDF Preview", "id": "Keluar dari PDF Preview"],
        "menu.file": ["en": "File", "id": "Berkas"],
        "menu.open": ["en": "Open…", "id": "Buka…"],
        "menu.openRecent": ["en": "Open Recent", "id": "Buka Terakhir"],
        "menu.noRecent": ["en": "No Recent Documents", "id": "Tidak Ada Dokumen Terakhir"],
        "menu.clearRecent": ["en": "Clear Menu", "id": "Kosongkan Menu"],
        "menu.print": ["en": "Print…", "id": "Cetak…"],
        "menu.close": ["en": "Close", "id": "Tutup"],
        "menu.edit": ["en": "Edit", "id": "Edit"],
        "menu.undo": ["en": "Undo", "id": "Urungkan"],
        "menu.redo": ["en": "Redo", "id": "Ulangi"],
        "menu.cut": ["en": "Cut", "id": "Potong"],
        "menu.copy": ["en": "Copy", "id": "Salin"],
        "menu.paste": ["en": "Paste", "id": "Tempel"],
        "menu.selectAll": ["en": "Select All", "id": "Pilih Semua"],
        "menu.find": ["en": "Find…", "id": "Cari…"],
        "menu.view": ["en": "View", "id": "Tampilan"],
        "menu.zoomIn": ["en": "Zoom In", "id": "Perbesar Tampilan"],
        "menu.zoomOut": ["en": "Zoom Out", "id": "Perkecil Tampilan"],
        "menu.actualSize": ["en": "Actual Size", "id": "Ukuran Sebenarnya"],
        "menu.fitWidth": ["en": "Fit Width", "id": "Sesuaikan Lebar"],
        "menu.window": ["en": "Window", "id": "Jendela"],
        "menu.minimize": ["en": "Minimize", "id": "Perkecil"],
        "menu.zoom": ["en": "Zoom", "id": "Perbesar"],
        "menu.bringAll": ["en": "Bring All to Front", "id": "Bawa Semua ke Depan"],
        "toolbar.open": ["en": "Open", "id": "Buka"],
        "toolbar.previous": ["en": "Previous page", "id": "Halaman sebelumnya"],
        "toolbar.next": ["en": "Next page", "id": "Halaman berikutnya"],
        "toolbar.zoomOut": ["en": "Zoom out", "id": "Perkecil tampilan"],
        "toolbar.zoomIn": ["en": "Zoom in", "id": "Perbesar tampilan"],
        "toolbar.fitWidth": ["en": "Fit width", "id": "Sesuaikan lebar"],
        "toolbar.settings": ["en": "Settings", "id": "Pengaturan"],
        "toolbar.language": ["en": "Language", "id": "Bahasa"],
        "toolbar.askAI": ["en": "Ask AI", "id": "Tanya AI"],
        "toolbar.search": ["en": "Search", "id": "Cari"],
        "toolbar.page": ["en": "Page", "id": "Halaman"],
        "toolbar.of": ["en": "of", "id": "dari"],
        "toolbar.searchPlaceholder": ["en": "Search in Document", "id": "Cari di dokumen"],
    ]
}
