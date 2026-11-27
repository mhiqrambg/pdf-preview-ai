#!/bin/bash
set -euo pipefail
source "$(dirname "$0")/release.sh"
[[ $# == 2 && "$2" == --yes ]] || die "Usage: rollback-release.sh VERSION --yes"
[[ "$1" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || die "Invalid release version"
VERSION="$1"
TAG="v$VERSION"
require_clean
check_destination
query_release
query_tags
# Finish every read-only preflight before any release or tag deletion.
if [[ "$RELEASE_EXISTS" == 1 ]]; then
    echo "Deleting GitHub release $TAG."
    gh release delete "$TAG" --repo "github.com/$REPOSITORY" --yes
fi
if [[ -n "$REMOTE_TAG" ]]; then
    echo "Deleting remote tag $TAG."
    git -C "$ROOT" push "$DESTINATION" ":refs/tags/$TAG"
fi
if [[ "$LOCAL_TAG" == 1 ]]; then
    echo "Deleting local tag $TAG."
    git -C "$ROOT" tag -d "$TAG"
fi
echo "Rollback complete for $TAG (already-absent objects left absent)."
