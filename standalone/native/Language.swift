import Foundation

@MainActor enum Language {
    static var preference = UserDefaults.standard.string(forKey: "nativeLanguage") ?? "system"
    static var system: String {
        Locale.preferredLanguages.first?.hasPrefix("id") == true ? "id" : "en"
    }
    static var resolved: String {
        preference == "system" ? system : preference
    }
    static func text(_ en: String, _ id: String) -> String { resolved == "id" ? id : en }
    static func set(_ value: String) {
        preference = value
        UserDefaults.standard.set(value, forKey: "nativeLanguage")
    }
}
