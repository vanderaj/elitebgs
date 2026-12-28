# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Shared by deploy.sh and rollback.sh (sourced, not run).
# shellcheck shell=sh disable=SC2034

ROOT=${ELITEBGS_ROOT:-/opt/elitebgs}
RELEASES="$ROOT/releases"
CURRENT="$ROOT/current"
UNITS='elitebgs-backend elitebgs-eddn-listener elitebgs-tick-listener elitebgs-guild-bot elitebgs-mcp'

require_root() {
    if [ "$(id -u)" -ne 0 ]; then
        echo "$(basename "$0"): run as root" >&2
        exit 1
    fi
}

# The release the current symlink points at (a directory name), or nothing
current_release() {
    if [ -L "$CURRENT" ]; then
        basename "$(readlink "$CURRENT")"
    fi
}

# Point current at a release atomically (rename over the old symlink)
switch_to() {
    ln -sfn "releases/$1" "$ROOT/.current.new"
    mv -T "$ROOT/.current.new" "$CURRENT"
    echo "current -> $1"
}

# Restart the enabled services, so they run from the new current
restart_services() {
    for unit in $UNITS; do
        if systemctl is-enabled --quiet "$unit.service" 2>/dev/null; then
            systemctl restart "$unit.service"
            echo "restarted $unit"
        fi
    done
}

# Unpacked releases, newest first (release names are elitebgs-<version>-<commit>)
list_releases() {
    for dir in "$RELEASES"/elitebgs-*/; do
        [ -d "$dir" ] && printf '%s\n' "$dir"
    done | xargs -r ls -1td -- | xargs -r -n 1 basename
}
