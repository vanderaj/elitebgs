#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Build a release tarball from the committed tree at HEAD (uncommitted changes are left
# out): the services' production node_modules (one npm workspace install), the built
# frontend, and the MongoDB -> PostgreSQL migration tool (tools/mongo-to-postgres) for
# sites moving from MongoDB.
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
    LICENSE package.json package-lock.json .node-version packages \
    backend eddn_listener tick_listener guild_bot mcp frontend shared openapi deploy \
    dev_proxy tools/eddn-capture tools/mongo-to-postgres
tar -x -C "$stage" -f "$work/source.tar"
rm "$work/source.tar"

# The packages are npm workspaces with one lockfile. Build the frontend with every
# dependency installed, then reinstall only the services' production dependencies.
echo "build-release: frontend"
(cd "$stage" && npm ci --no-audit --no-fund && npm run build -w frontend)
# Only the static build is deployed: nginx serves it
find "$stage/frontend" -mindepth 1 -maxdepth 1 ! -name dist -exec rm -rf {} +

echo "build-release: services"
rm -rf "$stage/node_modules" "$stage"/*/node_modules "$stage"/packages/*/node_modules
(cd "$stage" && npm ci --omit=dev --no-audit --no-fund \
    -w packages/db -w packages/service -w backend -w eddn_listener -w tick_listener -w guild_bot -w mcp \
    -w tools/mongo-to-postgres)
for service in packages/db packages/service backend eddn_listener tick_listener guild_bot mcp tools/mongo-to-postgres; do
    rm -rf "${stage:?}/$service/test"
done
# Development-only workspaces: in the archive only so npm ci sees the whole lockfile
rm -rf "${stage:?}/dev_proxy" "${stage:?}/tools/eddn-capture"
# openapi/ only provides the bundle the backend serves
find "$stage/openapi" -mindepth 1 -maxdepth 1 ! -name dist -exec rm -rf {} +

printf 'release=%s\nversion=%s\ncommit=%s\nbuilt=%s\n' \
    "$name" "$version" "$(git -C "$repo" rev-parse HEAD)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    > "$stage/RELEASE"

mkdir -p "$out"
tar -C "$work" -czf "$out/$name.tar.gz" "$name"
echo "$out/$name.tar.gz"
