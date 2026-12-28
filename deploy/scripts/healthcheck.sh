#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Check the health endpoint of every enabled Elite BGS service on this host, retrying
# while services start. Exits 0 when all are healthy, 1 otherwise.
#
#   healthcheck.sh [--timeout SECONDS] [--url https://example.org/]
#
# --url also fetches the site's front page through nginx.

set -eu

timeout=90
url=

while [ $# -gt 0 ]; do
    case "$1" in
        --timeout) timeout=$2; shift 2 ;;
        --url) url=$2; shift 2 ;;
        -h | --help) sed -n '5,10p' "$0"; exit 0 ;;
        *) echo "healthcheck: unknown argument $1" >&2; exit 2 ;;
    esac
done

# unit port
services='elitebgs-backend 4011
elitebgs-eddn-listener 4013
elitebgs-tick-listener 4014
elitebgs-guild-bot 4015
elitebgs-mcp 4016'

deadline=$(($(date +%s) + timeout))
failed=0

check() {
    # $1 name, $2 url
    while :; do
        if curl --silent --show-error --fail --max-time 5 --output /dev/null "$2" 2>/dev/null; then
            echo "healthy: $1"
            return 0
        fi
        if [ "$(date +%s)" -ge "$deadline" ]; then
            echo "UNHEALTHY: $1 ($2)" >&2
            return 1
        fi
        sleep 3
    done
}

echo "$services" | {
    while read -r unit port; do
        if ! systemctl is-enabled --quiet "$unit.service" 2>/dev/null; then
            echo "skipped (not enabled): $unit"
            continue
        fi
        check "$unit" "http://127.0.0.1:$port/health" || failed=1
    done
    if [ -n "$url" ]; then
        check "site" "$url" || failed=1
    fi
    exit "$failed"
}
