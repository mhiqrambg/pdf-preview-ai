// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "PDFPreviewHostPolicy",
    platforms: [.macOS(.v15)],
    products: [.library(name: "HostPolicy", targets: ["HostPolicy"])],
    targets: [
        .target(name: "HostPolicy", path: "native",
                sources: ["AppMain.swift", "HostPolicy.swift", "ViewerBridge.swift", "HTTPStream.swift",
                          "ResourceRouter.swift", "Language.swift", "DocumentHub.swift", "ReaderWindow.swift"]),
        .testTarget(name: "HostPolicyTests", dependencies: ["HostPolicy"], path: "tests",
                    exclude: ["sync-resources-test.py", "packaging-check.sh"]),
    ]
)
