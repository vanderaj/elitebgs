#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Switch back to an earlier release and restart the services. Run as root on the host.
#
#   rollback.sh [RELEASE]     (default: the newest release older than the current one)
#   rollback.sh --list
#
# Schema migrations are not undone: the older release must work with the newer schema
# (release notes say when it cannot; restore a backup then).

set -eu

here=$(dirname "$(readlink -f "$0")")
. "$here/lib.sh"

current=$(current_release)

if [ "${1:-}" = "--list" ]; then
    list_releases | while read -r r; do
        if [ "$r" = "$current" ]; then echo "$r (current)"; else echo "$r"; fi
    done
    exit 0
fi
require_root

if [ $# -ge 1 ]; then
    target=$1
else
    target=$(list_releases | grep -vxF "$current" | head -n 1 || true)
fi
case "$target" in
    '' ) echo "rollback: no earlier release" >&2; exit 1 ;;
    */* | .*) echo "rollback: bad release name $target" >&2; exit 2 ;;
esac
[ -d "$RELEASES/$target" ] || { echo "rollback: no release $target" >&2; exit 1; }

switch_to "$target"
restart_services
"$here/healthcheck.sh"
