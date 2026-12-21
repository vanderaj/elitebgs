# Runtime and database versions

The versions Elite BGS runs on, for development, CI and a new production host (Debian 13).
Checked 2026-12-21. Update this file when a version moves.

| Component | Version | Dev and CI | Production host (Debian 13) |
| --- | --- | --- | --- |
| Node.js | 26 (current LTS) | `.node-version` at the repository root (fnm locally, `node-version-file` in CI) | NodeSource or the official tarball, pinned to 26 (Debian's package lags) |
| PostgreSQL | 19 (17 or later works) | `postgres:19` in `dev/compose.yaml` | Debian 13's own `postgresql` package (17), or 19 from the PostgreSQL project's apt repo (`apt.postgresql.org`, `trixie-pgdg`) |
| Redis (optional cache) | 8.x (8.12 when checked) | `redis:8` in `dev/compose.yaml` (`--profile redis`) | Redis's own apt repo, or Debian's package if it is 8.x. Valkey 8+ also works with `@redis/client` but isn't tested |
| MongoDB | only to move an old site: 9.0 or whatever the old site runs | `mongo:9.0` in `dev/compose.yaml`, profile `migrate`, for the migration tool's tests | not needed; see [migrate-from-mongodb.md](migrate-from-mongodb.md) |

PostgreSQL 14 is the oldest that could run the schema (it uses SQL-standard function bodies), but only 17 and 19 are tested. Nothing in Elite BGS needs an extension.

## Drivers

- `pg` 8 (node-postgres) with Kysely 0.29 as the query builder, in `@elitebgs/db` (`packages/db`), which every service uses. Sessions are stored through `connect-pg-simple` 10.
- `@redis/client` 6 in the backend.
- The MongoDB Node.js driver 7.9, only in `tools/mongo-to-postgres`. Driver 7.3 and later speak MongoDB 9.0's wire protocol, and the driver reads MongoDB 4.2 and later.

## Held back on purpose

- TypeScript stays on 5.9: `typescript-eslint` accepts only `<6.1` and `openapi-typescript` only `^5`. TypeScript 7, the native compiler, also needs `vue-tsc` to support it.

## Upgrading PostgreSQL

A major upgrade (17 → 19, say) changes the on-disk format. On Debian, with both versions installed:

1. Stop the Elite BGS services: `systemctl stop elitebgs.target`.
2. Back up: `pg_dump -Fc elite_bgs > elite_bgs.dump` (as the `postgres` user, or the role that owns the database).
3. `pg_upgradecluster 17 main` upgrades the cluster in place (it keeps the old one until you drop it). Or create a cluster on the new version and restore the dump into it with `pg_restore`.
4. Start the services and check `/opt/elitebgs/bin/healthcheck.sh`, then `pg_dropcluster 17 main` once you are happy.

Minor upgrades (19.0 → 19.1) are ordinary package updates and need none of this.

Schema changes within Elite BGS are migrations (`packages/db/migrations`), applied by `npm run db:migrate` or by `deploy.sh`, not by hand.
