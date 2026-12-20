#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Start or remove the prototype's PostgreSQL container (podman), bound to 127.0.0.1.
#
#   pg.sh start     create elitebgs-pg-proto on port 5433 (PGPROTO_PORT) with a fresh password
#   pg.sh restart   restart it (empties PostgreSQL's own cache; the OS page cache stays)
#   pg.sh rm        remove the container and its data
#
# The password is written to .secret/password (mode 600, gitignored) and never printed.

set -eu

here=$(dirname "$(readlink -f "$0")")
name=elitebgs-pg-proto
port=${PGPROTO_PORT:-5433}
image=docker.io/library/postgres:19

case "${1:-}" in
    start)
        mkdir -p "$here/.secret"
        chmod 700 "$here/.secret"
        umask 077
        openssl rand -hex 24 > "$here/.secret/password"
        # Settings for a 32 GB dev box: the whole data set fits in shared_buffers plus the OS
        # cache, as it fits in MongoDB's WiredTiger cache
        podman run -d --name "$name" -p "127.0.0.1:$port:5432" \
            -e POSTGRES_USER=elitebgs -e POSTGRES_DB=elitebgs \
            -e POSTGRES_PASSWORD_FILE=/run/secrets/pgpass \
            -v "$here/.secret/password:/run/secrets/pgpass:ro,Z" \
            --shm-size=1g \
            "$image" \
            -c shared_buffers=2GB -c effective_cache_size=8GB -c work_mem=64MB \
            -c maintenance_work_mem=1GB -c max_wal_size=4GB \
            -c default_toast_compression=lz4 >/dev/null
        # Wait until it accepts connections
        i=0
        until podman exec "$name" pg_isready -q -U elitebgs -d elitebgs; do
            i=$((i + 1))
            [ "$i" -lt 60 ] || { echo "pg.sh: PostgreSQL did not start" >&2; exit 1; }
            sleep 1
        done
        echo "pg.sh: $name is up on 127.0.0.1:$port"
        ;;
    restart)
        podman restart "$name" >/dev/null
        until podman exec "$name" pg_isready -q -U elitebgs -d elitebgs; do sleep 1; done
        echo "pg.sh: $name restarted"
        ;;
    rm)
        podman rm -f "$name" >/dev/null
        rm -rf "$here/.secret"
        echo "pg.sh: $name removed"
        ;;
    *)
        sed -n '5,11p' "$0"
        exit 2
        ;;
esac
