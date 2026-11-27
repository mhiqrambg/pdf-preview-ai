#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export ROOT
python3 - <<'PY'
import hashlib, json, os, shutil, struct, subprocess
from pathlib import Path
root = Path(os.environ["ROOT"])
dest = root / "standalone"
manifest = []
allowed = {"index.html", "pdf-viewer.js", "pdf-viewer.css", "pdf.worker.min.mjs", "assets/empty-document.png"}
if (dest / "Viewer").exists():
    unexpected = {str(p.relative_to(dest / "Viewer")) for p in (dest / "Viewer").rglob("*") if p.is_file()} - allowed
    if unexpected:
        raise SystemExit(f"Unexpected existing viewer resources, inspect before removing: {sorted(unexpected)}")
def copy(source, target):
    source, target = root / source, dest / target
    if not source.is_file():
        raise SystemExit(f"Required resource/notice missing: {source}")
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
    manifest.append({"source": str(source.relative_to(root)), "output": str(target.relative_to(dest)),
                     "sha256": hashlib.sha256(target.read_bytes()).hexdigest()})
for name in ["index.html", "pdf-viewer.js", "pdf-viewer.css", "pdf.worker.min.mjs", "assets/empty-document.png"]:
    copy("pdf-preview-ai/PDFViewer/" + name, "Viewer/" + name)
for name in ["pdfjs-dist/LICENSE", "dompurify/LICENSE", "dompurify/LICENSE-MPL", "marked/LICENSE", "katex/LICENSE"]:
    copy("scripts/pdf-viewer-bundle/node_modules/" + name, "Notices/" + name)
# Require known PDF.js support notices even when support bytes are embedded.
for path in [
    "cmaps/LICENSE", "standard_fonts/LICENSE_FOXIT", "standard_fonts/LICENSE_LIBERATION",
    "wasm/LICENSE_JBIG2", "wasm/LICENSE_OPENJPEG", "wasm/LICENSE_PDFJS_JBIG2",
    "wasm/LICENSE_PDFJS_OPENJPEG", "wasm/LICENSE_PDFJS_QCMS", "wasm/LICENSE_PDFJS_QUICKJS",
    "wasm/LICENSE_QCMS", "wasm/LICENSE_QUICKJS", "iccs/LICENSE",
]:
    name = "pdfjs-dist/" + path
    copy("scripts/pdf-viewer-bundle/node_modules/" + name, "Notices/" + name)
copy("LICENSE", "Notices/PROJECT-LICENSE")
font_notices = []
fonts = sorted((root / "scripts/pdf-viewer-bundle/node_modules/katex/dist/fonts").glob("*.ttf"))
if not fonts:
    raise SystemExit("Required KaTeX font metadata missing")
for source in fonts:
    data = source.read_bytes()
    notices = set()
    for i in range(struct.unpack_from(">H", data, 4)[0]):
        tag, checksum, offset, length = struct.unpack_from(">4sIII", data, 12 + 16*i)
        if tag != b"name":
            continue
        fmt, count, start = struct.unpack_from(">HHH", data, offset)
        for j in range(count):
            platform, encoding, language, name, size, pos = struct.unpack_from(">6H", data, offset + 6 + 12*j)
            if name in (0, 13, 14):
                text = data[offset+start+pos:offset+start+pos+size].decode("utf-16-be" if platform in (0, 3) else "mac_roman")
                notices.add(text)
    if not any("SIL Open Font License" in value for value in notices):
        raise SystemExit(f"Missing font license declaration: {source}")
    font_notices.append(source.name + "\n" + "\n\n".join(sorted(notices)))
    manifest.append({"source": str(source.relative_to(root)), "output": "Notices/katex/FONT-NOTICES.txt",
                     "transform": "extract sfnt name table copyright/license/URL fields 0, 13, 14",
                     "source_sha256": hashlib.sha256(data).hexdigest()})
(dest / "Notices/katex/FONT-NOTICES.txt").write_text("\n\n".join(font_notices) + "\n")
ofl = dest / "Notices/katex/OFL-1.1.txt"
if not ofl.is_file():
    raise SystemExit("Required SIL OFL 1.1 text missing")
manifest.append({"source": "https://openfontlicense.org/documents/OFL.txt",
                 "output": "Notices/katex/OFL-1.1.txt",
                 "transform": "license text, excluding example copyright template and separator lines",
                 "sha256": hashlib.sha256(ofl.read_bytes()).hexdigest()})
for mode in ["light", "dark"]:
    copy(f"pdf-preview-ai/Assets.xcassets/AppLogo.imageset/AppLogo-{mode}.png",
         f"Assets.xcassets/AppLogo.imageset/AppLogo-{mode}.png")
images = [{"idiom": "universal", "filename": "AppLogo-light.png"},
          {"idiom": "universal", "filename": "AppLogo-dark.png", "appearances": [{"appearance": "luminosity", "value": "dark"}]}]
(dest / "Assets.xcassets/AppLogo.imageset/Contents.json").write_text(json.dumps({"images": images, "info": {"author": "xcode", "version": 1}}, indent=2) + "\n")
# Conventional macOS icon slots, newly rasterized from the owner's light artwork.
icon = dest / "Assets.xcassets/AppIcon.appiconset"
icon.mkdir(parents=True, exist_ok=True)
images = []
for size in [16, 32, 128, 256, 512]:
    for scale in [1, 2]:
        name = f"icon-{size}@{scale}x.png"
        source = root / "pdf-preview-ai/AppIcon.icon/Assets/AppIcon Light.png"
        target = icon / name
        subprocess.run(["sips", "-z", str(size*scale), str(size*scale), str(source), "--out", str(target)],
                       check=True, stdout=subprocess.DEVNULL)
        images.append({"idiom": "mac", "size": f"{size}x{size}", "scale": f"{scale}x", "filename": name})
        manifest.append({"source": str(source.relative_to(root)), "output": str(target.relative_to(dest)),
                         "transform": f"sips -z {size*scale} {size*scale}", "sha256": hashlib.sha256(target.read_bytes()).hexdigest()})
copy("pdf-preview-ai/AppIcon.icon/Assets/AppIcon Dark.png", "Artwork/AppIcon Dark.png")
for appearance in ("Light", "Dark"):
    copy(f"pdf-preview-ai/AppIcon.icon/Assets/AppIcon {appearance}.png", f"AppIcon.icon/Assets/{appearance}.png")
dark_asset = "Assets.xcassets/DockIconDark.imageset"
copy("pdf-preview-ai/AppIcon.icon/Assets/AppIcon Dark.png", f"{dark_asset}/icon.png")
(dest / dark_asset / "Contents.json").write_text(json.dumps({
    "images": [{"idiom": "universal", "filename": "icon.png"}],
    "info": {"author": "xcode", "version": 1},
}, indent=2) + "\n")
(icon / "Contents.json").write_text(json.dumps({"images": images, "info": {"author": "xcode", "version": 1}}, indent=2) + "\n")
(dest / "Notices/resource-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(f"Synced {len(manifest)} resources/notices; see Notices/RESOURCE-NOTES.md for unresolved permissions.")
PY
