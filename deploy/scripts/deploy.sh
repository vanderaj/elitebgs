#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Install a release tarball from build-release.sh and switch to it. Run as root on the
# host. On a failed health check it switches back to the previous release.
#
#   deploy.sh [--keep N] [--url https://example.org/] TARBALL
#
#   --keep N        releases to keep, counting the current one (default 5)
#   --url URL       also check the site's front page through nginx
#
# Before switching it applies the new release's pending schema migrations
# (packages/db/migrations; the database records which have run), as the elitebgs user
# with the backend's credentials. A failed migration stops the deploy with the old
# release still live, and leaves the database as it was (each runs in a transaction).

set -eu

here=$(dirname "$(readlink -f "$0")")
. "$here/lib.sh"

keep=5
url=
while [ $# -gt 0 ]; do
    case "$1" in
        --keep) keep=$2; shift 2 ;;
        --url) url=$2; shift 2 ;;
        -h | --help) sed -n '5,15p' "$0"; exit 0 ;;
        -*) echo "deploy: unknown option $1" >&2; exit 2 ;;
        *) break ;;
    esac
done
[ $# -eq 1 ] || { echo "usage: deploy.sh [options] TARBALL" >&2; exit 2; }
tarball=$1
require_root

release=$(basename "$tarball" .tar.gz)
case "$release" in
    elitebgs-*) ;;
    *) echo "deploy: $tarball is not a build-release.sh tarball" >&2; exit 2 ;;
esac
target="$RELEASES/$release"

if [ -d "$target" ]; then
    echo "deploy: $release is already unpacked; using it"
else
    tmp="$RELEASES/.unpack-$release"
    rm -rf "$tmp"
    mkdir -p "$tmp"
    tar -xzf "$tarball" -C "$tmp" --no-same-owner
    [ -f "$tmp/$release/RELEASE" ] || { echo "deploy: no RELEASE file in $tarball" >&2; rm -rf "$tmp"; exit 1; }
    # Root owns the code; the services can read it but not change it
    chown -R root:root "$tmp/$release"
    chmod -R u=rwX,go=rX "$tmp/$release"
    mv "$tmp/$release" "$target"
    rmdir "$tmp"
    echo "unpacked $release"
fi

echo "schema migrations"
systemd-run --quiet --wait --pipe --collect \
    --unit="elitebgs-migrate-$(date +%s)" \
    --uid=elitebgs --gid=elitebgs \
    --working-directory="$target/packages/db" \
    -p LoadCredential=secrets.env:/etc/elitebgs/credentials/backend.env \
    -p EnvironmentFile=-/etc/elitebgs/backend.env \
    -E NODE_ENV=production -E ELITEBGS_SKIP_DOTENV=true \
    /usr/bin/node src/cli.ts migrate

previous=$(current_release)
switch_to "$release"
restart_services

if "$here/healthcheck.sh" ${url:+--url "$url"}; then
    echo "deployed $release"
else
    echo "deploy: health check failed" >&2
    if [ -n "$previous" ] && [ "$previous" != "$release" ]; then
        switch_to "$previous"
        restart_services
        echo "deploy: rolled back to $previous; journalctl -u 'elitebgs-*' shows why" >&2
    fi
    exit 1
fi

# Keep the newest releases (by unpack time), never the current or previous one
list_releases | tail -n "+$((keep + 1))" | while read -r old; do
    if [ "$old" != "$release" ] && [ "$old" != "$previous" ]; then
        rm -rf "${RELEASES:?}/$old"
        echo "removed $old"
    fi
done
