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
# mongod and redis-server are only ordering hints: they needn't exist here
(cd "$work" && SYSTEMD_LOG_LEVEL=notice systemd-analyze verify --man=no ./elitebgs-*.service ./elitebgs.target)
for unit in "$work"/elitebgs-*.service; do
    level=$(systemd-analyze security --offline=yes --no-pager --threshold=20 "$unit" | tail -n 1)
    echo "$level"
done

echo "== nginx -t"
mkdir -p "$work/nginx/conf.d" "$work/nginx/cert" "$work/dist"
for f in http https; do
    sed -e 's/@DOMAIN@/example.org/g' -e 's|/etc/letsencrypt/live/example.org|/etc/nginx/cert|' \
        "$here/nginx/elitebgs-$f.conf" > "$work/nginx/conf.d/elitebgs-$f.conf"
done
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=example.org \
    -keyout "$work/nginx/cert/privkey.pem" -out "$work/nginx/cert/fullchain.pem" 2>/dev/null
chmod -R a+rX "$work"
"$engine" run --rm -e NGINX_ENTRYPOINT_QUIET_LOGS=1 \
    -v "$work/nginx/conf.d:/etc/nginx/conf.d:ro,Z" \
    -v "$here/nginx/snippets:/etc/nginx/snippets:ro,Z" \
    -v "$work/nginx/cert:/etc/nginx/cert:ro,Z" \
    -v "$work/dist:/opt/elitebgs/current/frontend/dist:ro,Z" \
    docker.io/library/nginx:stable nginx -t -q
echo "deploy/check.sh: all good"
