#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# Runs once, as the container's superuser, when the PostgreSQL container initialises an
# empty data volume. Creates the least-privilege application role and gives it the
# elite_bgs database. The tables come from the migrations (npm run db:migrate).

set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -v app_user="$POSTGRES_APP_USER" -v app_password="$POSTGRES_APP_PASSWORD" <<'EOSQL'
CREATE ROLE :"app_user" LOGIN PASSWORD :'app_password';
-- The owner can create the tables and the tests' throwaway schemas, and nothing outside
-- this database.
ALTER DATABASE elite_bgs OWNER TO :"app_user";
ALTER SCHEMA public OWNER TO :"app_user";
EOSQL
