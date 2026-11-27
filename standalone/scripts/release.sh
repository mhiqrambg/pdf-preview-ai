#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPOSITORY="mhiqrambg/pdf-preview-ai"
DESTINATION="https://github.com/$REPOSITORY.git"
die() { echo "Error: $*" >&2; exit 1; }
read_version() {
    local values
    values="$(python3 - "$ROOT/Version.xcconfig" <<'PY'
import pathlib, re, sys
text=pathlib.Path(sys.argv[1]).read_text()
def setting(key, pattern):
    values=re.findall(r"^\s*"+key+r"\s*=\s*(.*?)\s*$",text,re.M)
    if len(values)!=1 or not re.fullmatch(pattern,values[0]):
        raise SystemExit("Invalid or duplicate "+key)
    return values[0]
print(setting("MARKETING_VERSION",r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)"))
print(setting("CURRENT_PROJECT_VERSION",r"[1-9][0-9]*"))
PY
)" || die "Invalid Version.xcconfig"
    VERSION="${values%%$'\n'*}"
    BUILD="${values#*$'\n'}"
    TAG="v$VERSION"
}
require_clean() {
    local status
    status="$(git -C "$ROOT" status --porcelain --untracked-files=all)" || die "Cannot inspect working tree"
    [[ -z "$status" ]] || die "Commit or move all changes, including untracked files, before publication"
}
check_destination() {
    local urls code
    # Even the literal HTTPS destination can be redirected by effective Git config.
    if git -C "$ROOT" config --includes --get-regexp '^url\..*\.(insteadof|pushinsteadof)$' >/dev/null; then
        die "Git URL rewrite rules are unsupported; remove insteadOf/pushInsteadOf rules before publication or rollback"
    else
        code=$?
        [[ "$code" == 1 ]] || die "Cannot inspect effective Git URL rewrite configuration"
    fi
    # Verify both configured directions; mutations still use the canonical URL.
    urls="$(git -C "$ROOT" remote get-url --all origin)" || die "Cannot read origin"
    valid_url "$urls" || die "Origin fetch destination is not the exact supported repository"
    urls="$(git -C "$ROOT" remote get-url --push --all origin)" || die "Cannot read origin push destination"
    valid_url "$urls" || die "Origin push destination is ambiguous or unsupported"
}
valid_url() {
    case "$1" in
        "https://github.com/$REPOSITORY"|"https://github.com/$REPOSITORY.git"|"git@github.com:$REPOSITORY"|"git@github.com:$REPOSITORY.git"|"ssh://git@github.com/$REPOSITORY"|"ssh://git@github.com/$REPOSITORY.git") return 0 ;;
        *) return 1 ;;
    esac
}
query_release() {
    local tags
    # A successful paginated list distinguishes absence from auth/network errors.
    tags="$(gh api --hostname github.com "repos/$REPOSITORY/releases?per_page=100" --paginate --jq '.[].tag_name')" ||
        die "Cannot query releases (authentication/network failure); nothing deleted or published"
    RELEASE_EXISTS=0
    if grep -Fxq "$TAG" <<< "$tags"; then RELEASE_EXISTS=1; fi
}
query_tags() {
    REMOTE_TAG="$(git -C "$ROOT" ls-remote --tags "$DESTINATION" "refs/tags/$TAG" "refs/tags/$TAG^{}")" ||
        die "Cannot query remote tags; nothing deleted or published"
    LOCAL_TAG=0
    if git -C "$ROOT" show-ref --verify --quiet "refs/tags/$TAG"; then
        LOCAL_TAG=1
    else
        local code=$?
        [[ "$code" == 1 ]] || die "Cannot query local tags"
    fi
}
verify_checksum() {
    python3 - "$1/PDF-Preview-ai.zip" "$1/PDF-Preview-ai.zip.sha256" <<'PY'
import hashlib, pathlib, re, sys, zipfile
archive, checksum=map(pathlib.Path,sys.argv[1:])
line=checksum.read_text()
match=re.fullmatch(r"([0-9a-f]{64})  PDF-Preview-ai\.zip\n",line)
if not match or match[1]=="0"*64:
    raise SystemExit("Missing or malformed release checksum")
if hashlib.sha256(archive.read_bytes()).hexdigest()!=match[1]:
    raise SystemExit("Release checksum mismatch")
with zipfile.ZipFile(archive) as z:
    if not z.namelist() or any(not n.startswith("PDF Preview.app/") or ".." in pathlib.PurePosixPath(n).parts for n in z.namelist()):
        raise SystemExit("Unexpected archive root")
print("Verified SHA-256: "+match[1])
PY
}
release_main() {
    local existing=0 output head remote_commit
    if [[ "${1:-}" == --existing-tag ]]; then existing=1; shift; fi
    [[ $# == 1 ]] || die "Usage: release.sh [--existing-tag] OUTPUT_DIRECTORY"
    output="$1"
    read_version
    require_clean
    check_destination
    query_release
    query_tags
    if [[ "$existing" == 0 ]]; then
        [[ "$LOCAL_TAG" == 0 && -z "$REMOTE_TAG" && "$RELEASE_EXISTS" == 0 ]] || die "$TAG already exists; use --existing-tag only for an intentional retry"
    else
        [[ -n "$REMOTE_TAG" && "$LOCAL_TAG" == 1 ]] || die "Retry requires an existing local and remote $TAG"
        head="$(git -C "$ROOT" rev-parse HEAD)"
        [[ "$(git -C "$ROOT" rev-list -n 1 "$TAG")" == "$head" ]] || die "Tag does not match HEAD"
        remote_commit="$(awk '$2 !~ /\^\{\}$/ {base=$1} $2 ~ /\^\{\}$/ {peeled=$1} END {print (peeled ? peeled : base)}' <<< "$REMOTE_TAG")"
        [[ "$remote_commit" == "$head" ]] || die "Remote tag does not match HEAD"
    fi
    bash "$ROOT/scripts/archive.sh" "$output"
    verify_checksum "$output"
    # Recheck after the build so edits during packaging cannot slip through.
    require_clean
    if [[ "$existing" == 0 ]]; then
        git -C "$ROOT" tag "$TAG"
        git -C "$ROOT" push "$DESTINATION" "refs/tags/$TAG:refs/tags/$TAG"
        echo "Pushed $TAG. The authorized workflow (or --existing-tag with a fresh output directory) must publish its assets."
        return
    fi
    if [[ "$RELEASE_EXISTS" == 0 ]]; then
        gh release create "$TAG" --repo "github.com/$REPOSITORY" --verify-tag --title "PDF Preview $VERSION" --notes "Unsigned macOS build. See standalone/README.md for installation and limitations."
    fi
    # Intentional retry replaces same-named assets. A failed upload is fatal.
    gh release upload "$TAG" "$output/PDF-Preview-ai.zip" "$output/PDF-Preview-ai.zip.sha256" --repo "github.com/$REPOSITORY" --clobber
    echo "Published $TAG to github.com/$REPOSITORY"
}
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then release_main "$@"; fi
