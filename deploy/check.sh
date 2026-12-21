#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Check the deployment files without a host: shellcheck the scripts, verify the systemd
# units and score their hardening, and run nginx -t on the site config with a throwaway
# certificate. Used by CI; locally it needs shellcheck, systemd-analyze, openssl and
# docker or podman.
#
#   deploy/check.sh

set -eu

here=$(dirname "$(readlink -f "$0")")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT INT TERM

if command -v podman >/dev/null 2>&1; then engine=podman; else engine=docker; fi

echo "== shellcheck"
(cd "$here/scripts" && shellcheck -x -s sh ./*.sh)
shellcheck -s sh "$here/check.sh"

echo "== systemd units"
cp "$here"/systemd/* "$work/"
# verify needs each ExecStart binary to exist. The units use /usr/bin/node (Node from
# NodeSource on the VPS); where Node lives elsewhere (CI's setup-node, fnm), check the
# copies against the node on PATH instead.
if [ ! -x /usr/bin/node ]; then
    node=$(command -v node) || { echo "check.sh: needs node on PATH to verify the units" >&2; exit 1; }
    sed -i "s|/usr/bin/node|$node|g" "$work"/elitebgs-*.service
fi
# postgresql and redis-server are only ordering hints: they needn't exist here
(cd "$work" && SYSTEMD_LOG_LEVEL=notice systemd-analyze verify --man=no ./elitebgs-*.service ./elitebgs.target)
for unit in "$work"/elitebgs-*.service; do
    level=$(systemd-analyze security --offline=yes --no-pager --threshold=20 "$unit" | tail -n 1)
    echo "$level"
done

echo "== nginx -t"
# Fill in a template as install.sh does: $1 file, $2 path prefix ('' or e.g. /elitebgs)
fill() {
    if [ -n "$2" ]; then
        sed -e "s|@PREFIX@|$2|g" -e 's|  *# @SUBPATH-ONLY@$||' "$1"
    else
        sed -e '/# @SUBPATH-ONLY@$/d' -e 's|@PREFIX@||g' "$1"
    fi | sed -e 's|@DIST@|/opt/elitebgs/current/frontend/dist|g' -e 's|@DOMAIN@|example.org|g' \
        -e 's|/etc/letsencrypt/live/example.org|/etc/nginx/cert|'
}
mkdir -p "$work/dist"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=example.org \
    -keyout "$work/privkey.pem" -out "$work/fullchain.pem" 2>/dev/null

# $1 layout name, $2 path prefix; $work/$1/conf.d already holds the layout's server blocks
nginx_test() {
    mkdir -p "$work/$1/snippets" "$work/$1/cert"
    cp "$here"/nginx/snippets/*.conf "$work/$1/snippets/"
    fill "$here/nginx/elitebgs-locations.conf" "$2" > "$work/$1/snippets/elitebgs-locations.conf"
    cp "$here/nginx/elitebgs-http-context.conf" "$work/$1/conf.d/elitebgs.conf"
    cp "$work/privkey.pem" "$work/fullchain.pem" "$work/$1/cert/"
    chmod -R a+rX "$work"
    "$engine" run --rm -e NGINX_ENTRYPOINT_QUIET_LOGS=1 \
        -v "$work/$1/conf.d:/etc/nginx/conf.d:ro,Z" \
        -v "$work/$1/snippets:/etc/nginx/snippets:ro,Z" \
        -v "$work/$1/cert:/etc/nginx/cert:ro,Z" \
        -v "$work/dist:/opt/elitebgs/current/frontend/dist:ro,Z" \
        docker.io/library/nginx:stable nginx -t -q
    echo "nginx -t passed: $1"
}

# A domain of its own
mkdir -p "$work/own/conf.d"
fill "$here/nginx/elitebgs-http.conf" '' > "$work/own/conf.d/elitebgs-http.conf"
fill "$here/nginx/elitebgs-https.conf" '' > "$work/own/conf.d/elitebgs-https.conf"
nginx_test own ''

# Under /elitebgs in another site's server block
mkdir -p "$work/shared/conf.d"
cp "$here/test/other-site.conf" "$work/shared/conf.d/"
nginx_test shared /elitebgs

echo "deploy/check.sh: all good"
