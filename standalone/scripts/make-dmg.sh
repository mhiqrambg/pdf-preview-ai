#!/bin/bash
# Usage: make-dmg.sh "/path/PDF Preview.app" PDF-Preview-ai.dmg
set -euo pipefail
app="$1"
out="$2"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R "$app" "$stage/"
ln -s /Applications "$stage/Applications"
hdiutil create -volname "PDF Preview" -srcfolder "$stage" -ov -format UDZO "$out"
