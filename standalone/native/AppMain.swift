import AppKit

#if !SWIFT_PACKAGE
@main
#endif
@MainActor final class AppMain: NSObject, NSApplicationDelegate {
    let hub = DocumentHub()
    private var appearanceObservation: NSKeyValueObservation?

    static func usesDarkIcon(for appearance: NSAppearance) -> Bool {
        appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
    }

    private func updateDockIcon() {
        let app = NSApplication.shared
        app.applicationIconImage = Self.usesDarkIcon(for: app.effectiveAppearance)
            ? NSImage(named: "DockIconDark")
            : nil
    }
    static func main() {
        let app = NSApplication.shared
        let delegate = AppMain()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        updateDockIcon()
        appearanceObservation = NSApplication.shared.observe(\.effectiveAppearance, options: [.new]) { [weak self] _, _ in
            Task { @MainActor in self?.updateDockIcon() }
        }
        NSWindow.allowsAutomaticWindowTabbing = true
        hub.menusChanged = { [weak self] in self?.buildMenus() }
        buildMenus()
        if hub.windows.isEmpty { hub.newWindow() }
    }

    func application(_ sender: NSApplication, openFiles filenames: [String]) {
        for name in filenames { hub.open(URL(fileURLWithPath: name)) }
        sender.reply(toOpenOrPrint: .success)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { hub.newWindow() }
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        for window in hub.windows { window.closeResources() }
    }

    var current: ReaderWindow? { hub.windows.first { $0.window?.isKeyWindow == true } ?? hub.windows.last }
    @objc func openFile() { hub.chooseFile() }
    @objc func showAbout() {
        let app = NSApplication.shared
        let icon = NSImage(named: Self.usesDarkIcon(for: app.effectiveAppearance) ? "DockIconDark" : NSImage.applicationIconName)
        let credits = NSMutableAttributedString(string: "© 2026 ")
        credits.append(NSAttributedString(string: "mibp.dev", attributes: [
            .link: "https://github.com/mhiqrambg",
        ]))
        var options: [NSApplication.AboutPanelOptionKey: Any] = [.credits: credits]
        if let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String {
            options[.applicationVersion] = "Version \(version)"
        }
        options[.applicationIcon] = icon
        app.orderFrontStandardAboutPanel(options: options)
    }
    @objc func newWindow() { hub.newWindow() }
    @objc func printPDF() { current?.printPDF() }
    @objc func find() { current?.focusFind() }
    @objc func clearFind() { current?.clearFind() }
    @objc func command(_ sender: NSMenuItem) {
        if let method = sender.representedObject as? String { current?.bridge.call(method) }
    }
    @objc func language(_ sender: NSMenuItem) {
        guard let value = sender.representedObject as? String else { return }
        Language.set(value)
        for reader in hub.windows { reader.bridge.call("setLanguagePreference", [value]) }
        buildMenus()
    }
    @objc func openRecent(_ sender: NSMenuItem) {
        if let url = sender.representedObject as? URL { hub.open(url) }
    }
    @objc func clearRecent() { NSDocumentController.shared.clearRecentDocuments(nil); buildMenus() }

    func buildMenus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let root = NSMenuItem()
            root.title = title
            root.submenu = NSMenu(title: title)
            bar.addItem(root)
            return root.submenu!
        }
        func add(_ parent: NSMenu, _ en: String, _ id: String, _ action: Selector, _ key: String = "",
                 method: String? = nil, modifiers: NSEvent.ModifierFlags = [.command]) {
            let item = NSMenuItem(title: Language.text(en, id), action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
            item.target = self
            item.representedObject = method
            parent.addItem(item)
        }
        let app = menu("PDF Preview")
        add(app, "About PDF Preview", "Tentang PDF Preview", #selector(showAbout))
        add(app, "Settings…", "Pengaturan…", #selector(command(_:)), ",", method: "openSettings")
        app.addItem(.separator())
        let quit = NSMenuItem(title: Language.text("Quit PDF Preview", "Keluar PDF Preview"),
            action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        app.addItem(quit)
        let file = menu(Language.text("File", "Berkas"))
        add(file, "Open…", "Buka…", #selector(openFile), "o")
        add(file, "New Window", "Jendela Baru", #selector(newWindow), "n")
        let recent = NSMenuItem(title: Language.text("Open Recent", "Buka Terakhir"), action: nil, keyEquivalent: "")
        recent.submenu = NSMenu(title: recent.title)
        for url in NSDocumentController.shared.recentDocumentURLs {
            let item = NSMenuItem(title: url.lastPathComponent, action: #selector(openRecent(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = url
            recent.submenu?.addItem(item)
        }
        add(recent.submenu!, "Clear Menu", "Bersihkan Menu", #selector(clearRecent))
        file.addItem(recent)
        add(file, "Print…", "Cetak…", #selector(printPDF), "p")
        file.addItem(NSMenuItem(title: Language.text("Close", "Tutup"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"))
        let edit = menu(Language.text("Edit", "Edit"))
        for (en, id, action, key) in [
            ("Undo", "Urungkan", Selector(("undo:")), "z"),
            ("Cut", "Potong", #selector(NSText.cut(_:)), "x"),
            ("Copy", "Salin", #selector(NSText.copy(_:)), "c"),
            ("Paste", "Tempel", #selector(NSText.paste(_:)), "v"),
            ("Select All", "Pilih Semua", #selector(NSText.selectAll(_:)), "a"),
        ] { edit.addItem(NSMenuItem(title: Language.text(en, id), action: action, keyEquivalent: key)) }
        add(edit, "Find…", "Cari…", #selector(find), "f")
        add(edit, "Find Next", "Cari Berikutnya", #selector(command(_:)), "g", method: "findNext")
        add(edit, "Find Previous", "Cari Sebelumnya", #selector(command(_:)), "g", method: "findPrevious", modifiers: [.command, .shift])
        add(edit, "Clear Find", "Hapus Pencarian", #selector(clearFind))
        let view = menu(Language.text("View", "Tampilan"))
        for (en, id, method, key) in [
            ("Next Page", "Halaman Berikutnya", "nextPage", "]"),
            ("Previous Page", "Halaman Sebelumnya", "previousPage", "["),
            ("Zoom In", "Perbesar", "zoomIn", "+"), ("Zoom Out", "Perkecil", "zoomOut", "-"),
            ("Actual Size", "Ukuran Asli", "actualSize", "0"),
            ("Fit Width", "Sesuaikan Lebar", "fitToWidth", ""),
            ("Assistant", "Asisten", "toggleSidebar", "\\"),
            ("Select Image Area", "Pilih Area Gambar", "startImageSelection", ""),
        ] { add(view, en, id, #selector(command(_:)), key, method: method) }
        let lang = menu(Language.text("Language", "Bahasa"))
        for (title, value) in [("System / Sistem", "system"), ("English", "en"), ("Bahasa Indonesia", "id")] {
            let item = NSMenuItem(title: title, action: #selector(language(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = value
            item.state = Language.preference == value ? .on : .off
            lang.addItem(item)
        }
        let window = menu(Language.text("Window", "Jendela"))
        window.addItem(NSMenuItem(title: Language.text("Minimize", "Minimalkan"),
            action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"))
        window.addItem(NSMenuItem(title: Language.text("Show All Tabs", "Tampilkan Semua Tab"),
            action: #selector(NSWindow.toggleTabOverview(_:)), keyEquivalent: ""))
        window.addItem(NSMenuItem(title: Language.text("Next Tab", "Tab Berikutnya"),
            action: #selector(NSWindow.selectNextTab(_:)), keyEquivalent: ""))
        window.addItem(NSMenuItem(title: Language.text("Previous Tab", "Tab Sebelumnya"),
            action: #selector(NSWindow.selectPreviousTab(_:)), keyEquivalent: ""))
        NSApp.windowsMenu = window
        NSApp.mainMenu = bar
    }
}
