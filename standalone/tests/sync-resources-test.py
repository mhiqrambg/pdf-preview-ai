#!/usr/bin/env python3
"""Run resource sync against disposable inputs, never alter installed dependencies."""
import os
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]
with tempfile.TemporaryDirectory(prefix="sync-notices-", dir=os.environ.get("NATIVE_REBUILD_ARTIFACTS")) as directory:
    fixture = Path(directory)
    manifest = json.loads((root / "standalone/Notices/resource-manifest.json").read_text())
    for entry in manifest:
        source = entry["source"]
        if source.startswith("https:"):
            continue
        target = fixture / source
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / source, target)
    for name in ["standalone/scripts/sync-resources.sh", "standalone/Notices/katex/OFL-1.1.txt"]:
        target = fixture / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / name, target)
    script = fixture / "standalone/scripts/sync-resources.sh"
    complete = subprocess.run(["bash", str(script)], capture_output=True, text=True)
    assert complete.returncode == 0, complete.stdout + complete.stderr
    print("PASS: complete disposable fixture syncs")
    missing = fixture / "scripts/pdf-viewer-bundle/node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION"
    missing.unlink()
    failed = subprocess.run(["bash", str(script)], capture_output=True, text=True)
    assert failed.returncode != 0, "Sync accepted missing LICENSE_LIBERATION"
    assert str(missing) in failed.stderr, failed.stderr
    print("PASS: missing support notice fails:", failed.stderr.strip())
