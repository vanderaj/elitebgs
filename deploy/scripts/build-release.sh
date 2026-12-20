#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Build a release tarball from the committed tree at HEAD (uncommitted changes are left
# out): production node_modules for each service and the built frontend.
#
#   build-release.sh [OUTPUT_DIR]      (default: the current directory)
#
# Run it on the same OS and CPU architecture as the host (Debian 13, x86-64) with the
# same Node major: zeromq and @resvg/resvg-js ship native binaries. VUE_APP_* variables
# in the environment are compiled into the public frontend bundle; never put a secret
# in one.
# For a site served under a path, set VUE_APP_BASE_PATH (e.g. /elitebgs/).

set -eu

out=${1:-.}
repo=$(git rev-parse --show-toplevel)
sha=$(git -C "$repo" rev-parse --short=12 HEAD)
version=$(node -p "require('$repo/package.json').version")
name="elitebgs-$version-$sha"

if [ -n "$(git -C "$repo" status --porcelain)" ]; then
    echo "build-release: note: uncommitted changes are not included" >&2
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT INT TERM
stage="$work/$name"
mkdir -p "$stage"

# (via a file, not a pipe: sh has no pipefail, and a failed archive must stop the build)
git -C "$repo" archive --format=tar --output="$work/source.tar" HEAD \
    LICENSE backend eddn_listener tick_listener guild_bot frontend shared openapi/dist deploy
tar -x -C "$stage" -f "$work/source.tar"
rm "$work/source.tar"

for service in backend eddn_listener tick_listener guild_bot; do
    echo "build-release: $service"
    (cd "$stage/$service" && npm ci --omit=dev --no-audit --no-fund)
    rm -rf "$stage/$service/test"
done

echo "build-release: frontend"
(cd "$stage/frontend" && npm ci --no-audit --no-fund && npm run build)
# Only the static build is deployed: nginx serves it
find "$stage/frontend" -mindepth 1 -maxdepth 1 ! -name dist -exec rm -rf {} +

printf 'release=%s\nversion=%s\ncommit=%s\nbuilt=%s\n' \
    "$name" "$version" "$(git -C "$repo" rev-parse HEAD)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    > "$stage/RELEASE"

mkdir -p "$out"
tar -C "$work" -czf "$out/$name.tar.gz" "$name"
echo "$out/$name.tar.gz"
