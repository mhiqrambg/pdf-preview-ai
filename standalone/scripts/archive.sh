#!/bin/bash
set -euo pipefail
source "$(dirname "$0")/release.sh"
[[ $# == 1 ]] || die "Usage: archive.sh OUTPUT_DIRECTORY"
read_version
mkdir -p "$1"
OUTPUT="$(cd "$1" && pwd)"
[[ ! -e "$OUTPUT/PDF-Preview-ai.zip" && ! -e "$OUTPUT/PDF-Preview-ai.zip.sha256" && ! -e "$OUTPUT/PDF-Preview-ai.dmg" ]] ||
    die "Output already exists; choose a fresh directory"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/pdf-preview archive.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
xcodebuild -project "$ROOT/pdf-preview-ai.xcodeproj" -scheme pdf-preview-ai \
    -configuration Release -destination 'generic/platform=macOS' \
    -derivedDataPath "$WORK/Derived Data" -archivePath "$WORK/PDF Preview.xcarchive" \
    'ARCHS=arm64 x86_64' ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO \
    CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= archive
APP="$WORK/PDF Preview.xcarchive/Products/Applications/PDF Preview.app"
python3 - "$ROOT" "$APP" "$VERSION" "$BUILD" <<'PY'
import hashlib, json, os, pathlib, plistlib, sys
root, app=map(pathlib.Path,sys.argv[1:3])
contents=app/"Contents"
with (contents/"Info.plist").open("rb") as f: info=plistlib.load(f)
expected={"CFBundleIdentifier":"dev.mibp.pdfpreviewai",
          "CFBundleShortVersionString":sys.argv[3], "CFBundleVersion":sys.argv[4],
          "LSMinimumSystemVersion":"15.0", "CFBundlePackageType":"APPL"}
for key, value in expected.items():
    if info.get(key)!=value: raise SystemExit(f"Stale or invalid {key}: {info.get(key)!r}, expected {value!r}")
name=info.get("CFBundleExecutable","")
if not name or pathlib.Path(name).name!=name: raise SystemExit("Invalid executable name")
executable=contents/"MacOS"/name
if not executable.is_file() or not os.access(executable,os.X_OK): raise SystemExit("Missing executable")
if executable.read_bytes()[:4] not in (b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf", b"\xca\xfe\xba\xbe", b"\xbe\xba\xfe\xca", b"\xca\xfe\xba\xbf"):
    raise SystemExit("Executable is not Mach-O")
resources=contents/"Resources"
if not (resources/"Assets.car").is_file(): raise SystemExit("Missing compiled artwork catalog")
for folder in ("Viewer","Notices"):
    files=[p for p in (root/folder).rglob("*") if p.is_file()]
    if not files: raise SystemExit("Missing prepared "+folder)
    for source in files:
        relative=source.relative_to(root)
        target=resources/relative
        if source.is_symlink() or target.is_symlink() or not target.is_file() or source.read_bytes()!=target.read_bytes():
            raise SystemExit("Missing or modified bundled resource: "+str(relative))
manifest=json.loads((resources/"Notices/resource-manifest.json").read_text())
if not isinstance(manifest,list) or not manifest: raise SystemExit("Empty resource manifest")
for entry in manifest:
    relative=pathlib.PurePosixPath(entry["output"])
    if relative.is_absolute() or ".." in relative.parts: raise SystemExit("Unsafe manifest path")
    source=root/relative
    if not source.is_file(): raise SystemExit("Missing manifest output: "+str(relative))
    if "sha256" in entry and hashlib.sha256(source.read_bytes()).hexdigest()!=entry["sha256"]:
        raise SystemExit("Prepared resource checksum mismatch: "+str(relative))
    if relative.parts[0] in ("Viewer","Notices") and not (resources/relative).is_file():
        raise SystemExit("Manifest output absent from app: "+str(relative))
print(f"Validated app {sys.argv[3]} ({sys.argv[4]}), executable, viewer and all notices/manifest.")
PY
EXECUTABLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Contents/Info.plist")"
ARCHITECTURES="$(lipo -archs "$APP/Contents/MacOS/$EXECUTABLE")"
[[ " $ARCHITECTURES " == *" arm64 "* && " $ARCHITECTURES " == *" x86_64 "* ]] ||
    die "Archive must contain arm64 and x86_64, found: $ARCHITECTURES"
ditto -c -k --keepParent --norsrc "$APP" "$WORK/PDF-Preview-ai.zip"
python3 - "$WORK/PDF-Preview-ai.zip" <<'PY'
import hashlib, pathlib, sys, zipfile
p=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(p) as z:
    if not z.namelist() or any(not n.startswith("PDF Preview.app/") or ".." in pathlib.PurePosixPath(n).parts for n in z.namelist()):
        raise SystemExit("Invalid zip root")
    if z.testzip() is not None: raise SystemExit("Corrupt zip")
digest=hashlib.sha256(p.read_bytes()).hexdigest()
p.with_suffix(".zip.sha256").write_text(digest+"  PDF-Preview-ai.zip\n")
print("SHA-256: "+digest)
PY
bash "$ROOT/scripts/make-dmg.sh" "$APP" "$WORK/PDF-Preview-ai.dmg"
mv "$WORK/PDF-Preview-ai.zip" "$WORK/PDF-Preview-ai.zip.sha256" "$WORK/PDF-Preview-ai.dmg" "$OUTPUT/"
echo "Archive: $OUTPUT/PDF-Preview-ai.zip"
echo "Disk image: $OUTPUT/PDF-Preview-ai.dmg"
