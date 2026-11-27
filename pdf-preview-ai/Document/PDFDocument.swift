import Cocoa
import Synchronization

final class PDFDocument: NSDocument {
    private nonisolated let storage = Mutex<Data?>(nil)

    var pdfData: Data? {
        storage.withLock { $0 }
    }

    override init() {
        super.init()
        hasUndoManager = false
    }

    override nonisolated class var autosavesInPlace: Bool {
        false
    }

    override var isDocumentEdited: Bool {
        false
    }

    override func makeWindowControllers() {
        let controller = PDFWindowController()
        addWindowController(controller)
        if let pdfData {
            controller.display(data: pdfData, fileName: fileURL?.lastPathComponent ?? displayName)
        }
    }

    override nonisolated func read(from data: Data, ofType typeName: String) throws {
        guard PDFResourceValidation.isPDF(data) else {
            throw CocoaError(.fileReadCorruptFile)
        }
        storage.withLock { $0 = data }
    }

    override nonisolated func data(ofType typeName: String) throws -> Data {
        throw CocoaError(.fileWriteNoPermission)
    }
}
