#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export REAL_GIT="$(command -v git)"
BASE="${PACKAGING_TEST_TMPDIR:-${TMPDIR:-/tmp}}"
mkdir -p "$BASE"
WORK="$(mktemp -d "$BASE/packaging fixtures.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/bin" "$WORK/template/scripts" "$WORK/template/Viewer" "$WORK/template/Notices"
printf 'MARKETING_VERSION = 0.0.1\nCURRENT_PROJECT_VERSION = 1\n' > "$WORK/template/Version.xcconfig"
printf 'viewer\n' > "$WORK/template/Viewer/index.html"
printf 'license\n' > "$WORK/template/Notices/PROJECT-LICENSE"
python3 - "$WORK/template" <<'PY'
import hashlib, json, pathlib, sys
p = pathlib.Path(sys.argv[1])
entries = [{"source": "fixture/"+f, "output": f, "sha256": hashlib.sha256((p/f).read_bytes()).hexdigest()}
           for f in ("Viewer/index.html", "Notices/PROJECT-LICENSE")]
(p/"Notices/resource-manifest.json").write_text(json.dumps(entries))
PY
cat > "$WORK/bin/git" <<'PY'
#!/usr/bin/env python3
import os, subprocess, sys
a=sys.argv[1:]
if a[:1]==["-C"]: a=a[2:]
mode=os.getenv("CASE","")
if a[:1]==["config"]:
    if mode=="config-query-fail": sys.exit(128)
    if mode.startswith("rewrite-"):
        sys.exit(subprocess.run([os.environ["REAL_GIT"], "-C", os.environ["FIXTURE"], *a]).returncode)
    sys.exit(1)
elif a[:2]==["status","--porcelain"]:
    if mode in ("dirty","untracked"): print(" M file" if mode=="dirty" else "?? file")
elif a[:2]==["remote","get-url"]:
    push="--push" in a
    url="https://github.com/mhiqrambg/pdf-preview-ai.git"
    if mode=="wrong-fetch" and not push: url="https://github.com/other/repo.git"
    if mode=="wrong-push" and push: url="git@github.com:other/repo.git"
    if mode=="lookalike": url="https://github.com.evil/mhiqrambg/pdf-preview-ai.git"
    if mode=="suffix": url+=".evil"
    if mode=="ssh" or mode.startswith("rewrite-"): url="git@github.com:mhiqrambg/pdf-preview-ai.git"
    print(url)
    if (mode=="multi-push" and push) or (mode=="multi-fetch" and not push): print(url)
elif a[:1]==["ls-remote"]:
    if mode=="git-network": sys.exit(128)
    if mode in ("remote-tag","existing","retry-ok","retry-workflow-fail","upload-fail","rollback-present","delete-fail","tag-mismatch") or (mode.startswith("rewrite-") and os.getenv("PACKAGING_SCRIPT")=="rollback-release"):
        print("a"*40+"\trefs/tags/v0.0.1")
elif a[:1]==["show-ref"]:
    if mode=="local-query-fail": sys.exit(128)
    sys.exit(0 if mode in ("local-tag","existing","upload-fail","rollback-present","delete-fail","tag-mismatch") or (mode.startswith("rewrite-") and os.getenv("PACKAGING_SCRIPT")=="rollback-release") else 1)
elif a[:1]==["rev-parse"]: print("a"*40)
elif a[:1]==["rev-list"]: print(("b" if mode=="tag-mismatch" else "a")*40)
elif a[:1] in (["tag"],["push"]):
    with open(os.environ["MUTATIONS"],"a") as f: f.write("git "+" ".join(a)+"\n")
else:
    print("Unexpected git call: "+repr(a),file=sys.stderr); sys.exit(99)
PY
cat > "$WORK/bin/gh" <<'PY'
#!/usr/bin/env python3
import os, sys
a=sys.argv[1:]; mode=os.getenv("CASE","")
if a[:1]==["api"]:
    if mode=="network": sys.exit(1)
    if mode in ("existing","upload-fail","rollback-present","delete-fail","release-only") or (mode.startswith("rewrite-") and os.getenv("PACKAGING_SCRIPT")=="rollback-release"): print("v0.0.1")
elif a[:1]==["release"]:
    with open(os.environ["MUTATIONS"],"a") as f: f.write("gh "+" ".join(a)+"\n")
    if mode=="upload-fail" and a[1]=="upload": sys.exit(1)
    if mode=="delete-fail" and a[1]=="delete": sys.exit(1)
elif a[:1]==["workflow"]:
    with open(os.environ["MUTATIONS"],"a") as f: f.write("gh "+" ".join(a)+"\n")
    if mode=="retry-workflow-fail" and a[1]=="run": sys.exit(1)
else: sys.exit(99)
PY
cat > "$WORK/bin/xcodebuild" <<'PY'
#!/usr/bin/env python3
import os, pathlib, plistlib, shutil, sys
a=sys.argv[1:]; mode=os.getenv("CASE","")
assert pathlib.Path(a[a.index("-project")+1]).name=="pdf-preview-ai.xcodeproj"
assert "archive" in a and "CODE_SIGNING_ALLOWED=NO" in a
if mode=="absent-app": sys.exit(0)
p=pathlib.Path(a[a.index("-archivePath")+1])/"Products/Applications/PDF Preview.app/Contents"
(p/"MacOS").mkdir(parents=True)
(p/"MacOS/PDF Preview").write_bytes(b"\xcf\xfa\xed\xfe"+b"fixture")
(p/"MacOS/PDF Preview").chmod(0o755)
if mode=="no-executable": (p/"MacOS/PDF Preview").unlink()
plist={"CFBundleExecutable":"PDF Preview","CFBundleIdentifier":"dev.mibp.pdfpreviewai",
       "CFBundleShortVersionString":"9.9.9" if mode=="stale" else "0.0.1",
       "CFBundleVersion":"1","LSMinimumSystemVersion":"15.0","CFBundlePackageType":"APPL"}
(p/"Info.plist").write_bytes(plistlib.dumps(plist))
for name in ("Viewer","Notices"): shutil.copytree(pathlib.Path(os.environ["FIXTURE"])/name,p/"Resources"/name)
(p/"Resources/Assets.car").write_bytes(b"compiled asset fixture")
if mode=="missing-notice": (p/"Resources/Notices/PROJECT-LICENSE").unlink()
if mode=="corrupt-resource": (p/"Resources/Viewer/index.html").write_text("changed")
PY
cat > "$WORK/bin/lipo" <<'SH'
#!/bin/bash
[[ "$1" == -archs && -f "$2" && $# == 2 ]] || exit 99
if [[ "$CASE" == one-architecture ]]; then echo arm64; else echo 'x86_64 arm64'; fi
SH
chmod +x "$WORK/bin/"*
export PATH="$WORK/bin:$PATH"
export MUTATIONS="$WORK/mutations"
passed=0
run_case() {
    local mode="$1" script="$2" expected="$3"
    shift 3
    export CASE="$mode"
    export PACKAGING_SCRIPT="$script"
    export FIXTURE="$WORK/case $passed"
    cp -R "$WORK/template" "$FIXTURE"
    cp "$ROOT/scripts/"{archive,release,rollback-release,make-dmg}.sh "$FIXTURE/scripts/"
    : > "$MUTATIONS"
    if [[ "$mode" == rewrite-* ]]; then
        export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$FIXTURE/global.config"
        "$REAL_GIT" init -q "$FIXTURE"
        local key="url.https://github.com/other-owner/other-repo.git.insteadOf"
        if [[ "$mode" == *push* ]]; then key="${key%insteadOf}pushInsteadOf"; fi
        case "$mode" in
            rewrite-local*) "$REAL_GIT" -C "$FIXTURE" config --local "$key" "https://github.com/mhiqrambg/pdf-preview-ai.git" ;;
            rewrite-global*) "$REAL_GIT" config --global "$key" "https://github.com/mhiqrambg/pdf-preview-ai.git" ;;
            rewrite-included*)
                "$REAL_GIT" config --file "$FIXTURE/included.config" "$key" "https://github.com/mhiqrambg/pdf-preview-ai.git"
                "$REAL_GIT" -C "$FIXTURE" config --local include.path "$FIXTURE/included.config"
                ;;
        esac
    fi
    if [[ "$mode" == malformed-version ]]; then
        printf 'MARKETING_VERSION = nope\nCURRENT_PROJECT_VERSION = 1\n' > "$FIXTURE/Version.xcconfig"
    fi
    if [[ "$mode" == missing-checksum || "$mode" == bad-checksum || "$mode" == zero-checksum || "$mode" == checksum-mismatch ]]; then
        cat > "$FIXTURE/scripts/archive.sh" <<'SH'
#!/bin/bash
mkdir -p "$1"
printf 'not a zip' > "$1/PDF-Preview-ai.zip"
if [[ "$CASE" == bad-checksum ]]; then printf 'REPLACE_ME\n' > "$1/PDF-Preview-ai.zip.sha256"; fi
if [[ "$CASE" == zero-checksum ]]; then printf '%064d  PDF-Preview-ai.zip\n' 0 > "$1/PDF-Preview-ai.zip.sha256"; fi
if [[ "$CASE" == checksum-mismatch ]]; then printf '%064d  PDF-Preview-ai.zip\n' 1 > "$1/PDF-Preview-ai.zip.sha256"; fi
SH
    fi
    set +e
    bash "$FIXTURE/scripts/$script.sh" "$@" > "$WORK/result" 2>&1
    code=$?
    set -e
    if [[ "$expected" == fail && "$code" == 0 ]] || [[ "$expected" == pass && "$code" != 0 ]]; then
        cat "$WORK/result"; echo "FAIL: $script/$mode ($code)"; exit 1
    fi
    if [[ "$expected" == fail && "$mode" != upload-fail && "$mode" != delete-fail && "$mode" != retry-workflow-fail && -s "$MUTATIONS" ]]; then
        cat "$MUTATIONS"; echo "FAIL: mutation before validation: $mode"; exit 1
    fi
    if [[ "$mode" == rewrite-* ]]; then
        grep -q 'Git URL rewrite rules are unsupported' "$WORK/result" || { cat "$WORK/result"; exit 1; }
    elif [[ "$mode" == config-query-fail ]]; then
        grep -q 'Cannot inspect effective Git URL rewrite configuration' "$WORK/result" || { cat "$WORK/result"; exit 1; }
    fi
    if [[ "$mode" == rollback-absent && -s "$MUTATIONS" ]]; then
        echo "FAIL: absent rollback mutated"; exit 1
    fi
    if [[ "$mode" == delete-fail ]] && grep -q '^git ' "$MUTATIONS"; then
        echo "FAIL: tag deletion after release deletion failed"; exit 1
    fi
    if [[ "$mode" == release-new ]] && grep -q '^gh ' "$MUTATIONS"; then
        echo "FAIL: local tag helper races the tag-triggered publisher"; exit 1
    fi
    if [[ "$mode" == verify-only && -s "$MUTATIONS" ]]; then
        echo "FAIL: verify-only mutated state"; cat "$MUTATIONS"; exit 1
    fi
    if [[ "$mode" == retry-ok ]]; then
        grep -q '^gh workflow run release.yml ' "$MUTATIONS" &&
            grep -q -- '--ref v0.0.1' "$MUTATIONS" &&
            grep -q -- '-f tag=v0.0.1' "$MUTATIONS" ||
            { echo "FAIL: retry did not dispatch the release workflow with the tag"; cat "$MUTATIONS"; exit 1; }
        if grep -q '^git ' "$MUTATIONS" || grep -q '^gh release ' "$MUTATIONS"; then
            echo "FAIL: retry moved a tag or published locally"; cat "$MUTATIONS"; exit 1
        fi
    fi
    if [[ "$expected" == pass && "$script" != archive && "$mode" != rollback-absent && "$mode" != verify-only ]]; then
        [[ -s "$MUTATIONS" ]] || { echo "FAIL: expected mutation not reached"; exit 1; }
        if grep '^git push ' "$MUTATIONS" | grep -v 'https://github.com/mhiqrambg/pdf-preview-ai.git'; then
            echo "FAIL: noncanonical push"; exit 1
        fi
    fi
    echo "PASS: $script/$mode"
    passed=$((passed+1))
}
OUT="$WORK/output with spaces"
for mode in absent-app stale no-executable one-architecture missing-notice corrupt-resource malformed-version; do
    run_case "$mode" archive fail "$OUT/$mode"
done
run_case archive-ok archive pass "$OUT/good"
run_case duplicate-output archive fail "$OUT/good"
for mode in dirty untracked wrong-fetch wrong-push lookalike suffix multi-push multi-fetch network git-network local-query-fail local-tag remote-tag release-only malformed-version existing; do
    run_case "$mode" release fail "$OUT/$mode"
done
run_case verify-only release pass --verify-only
run_case release-new release pass
run_case ssh release pass
run_case retry-ok release pass --retry
run_case retry-missing release fail --retry
run_case retry-workflow-fail release fail --retry
run_case tag-mismatch release fail --retry
for mode in dirty untracked wrong-fetch wrong-push lookalike suffix multi-push multi-fetch network git-network local-query-fail; do
    run_case "$mode" rollback-release fail 0.0.1 --yes
done
run_case rollback-absent rollback-release pass 0.0.1 --yes
run_case rollback-present rollback-release pass 0.0.1 --yes
run_case local-tag rollback-release pass 0.0.1 --yes
run_case remote-tag rollback-release pass 0.0.1 --yes
run_case release-only rollback-release pass 0.0.1 --yes
run_case delete-fail rollback-release fail 0.0.1 --yes
run_case malformed-rollback rollback-release fail nope --yes
for mode in rewrite-local rewrite-local-push rewrite-global rewrite-global-push rewrite-included rewrite-included-push config-query-fail; do
    run_case "$mode" release fail
    run_case "$mode" rollback-release fail 0.0.1 --yes
done
ruby - "$ROOT/distribution/pdf-preview-ai.rb" <<'RUBY'
def cask(_)
  yield
end
def version(_); end
source = File.read(ARGV[0])
["REPLACE_WITH_VERIFIED_RELEASE_SHA256", "0" * 64, "not-a-checksum"].each do |digest|
  begin
    eval(source.gsub("REPLACE_WITH_VERIFIED_RELEASE_SHA256", digest), TOPLEVEL_BINDING, ARGV[0])
  rescue RuntimeError => e
    abort e.message unless e.message.include?("release checksum")
    next
  end
  abort "Cask template unexpectedly installable"
end
puts "PASS: cask placeholder, zero and malformed checksums fail closed"
RUBY
echo "$passed packaging fixtures passed; no real git/gh mutations."
