import Cocoa

@main
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private static var retainedDelegate: AppDelegate?

    private let documentController = NSDocumentController.shared
    private var emptyWindowController: PDFWindowController?
    private var recentMenu: NSMenu?

    static func main() {
        let application = NSApplication.shared
        let delegate = AppDelegate()
        retainedDelegate = delegate
        application.delegate = delegate
        application.setActivationPolicy(.regular)
        application.run()
    }

    func applicationWillFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = makeMainMenu()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(languageChanged),
            name: .pdfPreviewLanguageChanged,
            object: nil
        )
    }

    @objc private func languageChanged() {
        NSApp.mainMenu = makeMainMenu()
        for window in NSApp.windows {
            guard let controller = window.windowController as? PDFWindowController else { continue }
            controller.applyLanguage()
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard PDFStartupPolicy.shouldShowEmptyWindow(documentCount: documentController.documents.count) else {
            return
        }
        showEmptyWindow()
    }

    func applicationShouldOpenUntitledFile(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationShouldHandleReopen(
        _ sender: NSApplication,
        hasVisibleWindows flag: Bool
    ) -> Bool {
        if !flag, documentController.documents.isEmpty {
            showEmptyWindow()
        }
        return true
    }

    private func showEmptyWindow() {
        let controller = PDFWindowController()
        emptyWindowController = controller
        controller.showWindow(nil)
    }

    func application(_ application: NSApplication, openFiles filenames: [String]) {
        emptyWindowController?.close()
        emptyWindowController = nil
        for name in filenames {
            documentController.openDocument(
                withContentsOf: URL(fileURLWithPath: name),
                display: true
            ) { _, _, error in
                if let error {
                    NSApp.presentError(error)
                }
            }
        }
        application.reply(toOpenOrPrint: .success)
    }


    @objc private func showAbout(_ sender: Any?) {
        let credits = NSMutableAttributedString(
            string: "mibp.dev",
            attributes: [
                .link: URL(string: "https://github.com/mhiqrambg")!,
                .font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize),
                .foregroundColor: NSColor.linkColor,
            ]
        )
        let centered = NSMutableParagraphStyle()
        centered.alignment = .center
        credits.addAttribute(
            .paragraphStyle,
            value: centered,
            range: NSRange(location: 0, length: credits.length)
        )
        var options: [NSApplication.AboutPanelOptionKey: Any] = [.credits: credits]
        if let logo = NSImage(named: "AppLogo") {
            options[.applicationIcon] = logo
        }
        NSApp.orderFrontStandardAboutPanel(options: options)
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        if menu === recentMenu {
            rebuildRecentMenu()
        }
    }

    private func rebuildRecentMenu() {
        guard let recentMenu else { return }
        recentMenu.removeAllItems()
        let urls = documentController.recentDocumentURLs
        if urls.isEmpty {
            recentMenu.addItem(withTitle: L10n.t("menu.noRecent"), action: nil, keyEquivalent: "").isEnabled = false
        } else {
            for url in urls.prefix(10) {
                let item = recentMenu.addItem(
                    withTitle: url.lastPathComponent,
                    action: #selector(openRecentDocument(_:)),
                    keyEquivalent: ""
                )
                item.target = self
                item.representedObject = url
                item.toolTip = url.path
            }
        }
        recentMenu.addItem(.separator())
        let clear = recentMenu.addItem(
            withTitle: L10n.t("menu.clearRecent"),
            action: #selector(clearRecentMenu(_:)),
            keyEquivalent: ""
        )
        clear.target = self
        clear.isEnabled = !urls.isEmpty
    }

    @objc private func openRecentDocument(_ sender: NSMenuItem) {
        guard let url = sender.representedObject as? URL else { return }
        documentController.openDocument(withContentsOf: url, display: true) { _, _, error in
            if let error {
                NSApp.presentError(error)
                return
            }
            self.emptyWindowController?.close()
            self.emptyWindowController = nil
        }
    }

    @objc private func clearRecentMenu(_ sender: Any?) {
        documentController.clearRecentDocuments(sender)
        rebuildRecentMenu()
    }

    private func makeMainMenu() -> NSMenu {
        let mainMenu = NSMenu()

        let appMenu = NSMenu()
        appMenu.addItem(withTitle: L10n.t("menu.about"), action: #selector(showAbout(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: L10n.t("menu.hide"), action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: L10n.t("menu.quit"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        addMenu(appMenu, title: "PDF Preview", to: mainMenu)

        let fileMenu = NSMenu()
        addItem(L10n.t("menu.open"), action: #selector(NSDocumentController.openDocument(_:)), key: "o", target: documentController, to: fileMenu)
        let recentMenu = NSMenu()
        recentMenu.delegate = self
        self.recentMenu = recentMenu
        let recentItem = fileMenu.addItem(withTitle: L10n.t("menu.openRecent"), action: nil, keyEquivalent: "")
        recentItem.submenu = recentMenu
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: L10n.t("menu.print"), action: #selector(PDFWindowController.printDocument(_:)), keyEquivalent: "p")
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: L10n.t("menu.close"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        addMenu(fileMenu, title: L10n.t("menu.file"), to: mainMenu)
        rebuildRecentMenu()

        let editMenu = NSMenu()
        editMenu.addItem(withTitle: L10n.t("menu.undo"), action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: L10n.t("menu.redo"), action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: L10n.t("menu.cut"), action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: L10n.t("menu.copy"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: L10n.t("menu.paste"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: L10n.t("menu.selectAll"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenu.addItem(.separator())
        editMenu.addItem(
            withTitle: L10n.t("menu.find"),
            action: #selector(PDFWindowController.focusSearch(_:)),
            keyEquivalent: "f"
        )
        addMenu(editMenu, title: L10n.t("menu.edit"), to: mainMenu)

        let viewMenu = NSMenu()
        viewMenu.addItem(withTitle: L10n.t("menu.zoomIn"), action: #selector(PDFWindowController.zoomIn(_:)), keyEquivalent: "=")
        viewMenu.addItem(withTitle: L10n.t("menu.zoomOut"), action: #selector(PDFWindowController.zoomOut(_:)), keyEquivalent: "-")
        viewMenu.addItem(withTitle: L10n.t("menu.actualSize"), action: #selector(PDFWindowController.actualSize(_:)), keyEquivalent: "0")
        viewMenu.addItem(withTitle: L10n.t("menu.fitWidth"), action: #selector(PDFWindowController.fitWidth(_:)), keyEquivalent: "9")
        addMenu(viewMenu, title: L10n.t("menu.view"), to: mainMenu)

        let windowMenu = NSMenu()
        windowMenu.addItem(withTitle: L10n.t("menu.minimize"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: L10n.t("menu.zoom"), action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(.separator())
        windowMenu.addItem(withTitle: L10n.t("menu.bringAll"), action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        NSApp.windowsMenu = windowMenu
        addMenu(windowMenu, title: L10n.t("menu.window"), to: mainMenu)

        return mainMenu
    }

    private func addMenu(_ menu: NSMenu, title: String, to mainMenu: NSMenu) {
        let item = NSMenuItem()
        item.submenu = menu
        mainMenu.addItem(item)
        menu.title = title
    }

    private func addItem(
        _ title: String,
        action: Selector,
        key: String,
        target: AnyObject,
        to menu: NSMenu
    ) {
        let item = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
        item.target = target
    }
}
