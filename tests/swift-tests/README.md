# Swift tests

Run all tests on macOS:

```sh
swift test --package-path tests/swift-tests
```

The package has no third-party dependencies. Each file under
`Sources/PDFPreviewCore/` is a symlink to the app source it covers, so the tests
run the real code rather than a copy:

| Test class | Covers |
| --- | --- |
| `PDFResourceValidationTests` | PDF signature check and the viewer asset allowlist served by the private scheme. |
| `AITransportValidationTests` | The native CORS fallback accepts only `http://` and `https://` URLs and bodies up to 1 MiB. |

The viewer itself is tested in `scripts/pdf-viewer-bundle/` with Vitest
(`npm test --prefix scripts/pdf-viewer-bundle`).
