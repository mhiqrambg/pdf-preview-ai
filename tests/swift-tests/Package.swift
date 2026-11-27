// swift-tools-version:6.0

import PackageDescription

let package = Package(
    name: "PDFPreviewTests",
    platforms: [.macOS(.v15)],
    targets: [
        .target(name: "PDFPreviewCore"),
        .testTarget(name: "PDFPreviewCoreTests", dependencies: ["PDFPreviewCore"]),
    ]
)
