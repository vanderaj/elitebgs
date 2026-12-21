---
name: db-migrations
description: Plan, write, test and run PostgreSQL schema and data migrations for Elite BGS (new tables, columns, indexes, constraints, backfills, data fixes for history/master inconsistencies), the MongoDB → PostgreSQL migration tool, and PostgreSQL server upgrades. Use whenever a change alters stored tables, columns, indexes or the shapes inside jsonb columns, or needs a backfill or cleanup of production data.
---

# PostgreSQL migrations

Production data in `elite_bgs` is append-heavy (the `*_history` tables) and written continuously by `eddn_listener` and `tick_listener`. Migrations must be safe to run while those writers are live, or must be explicitly scheduled with the writers stopped.

## Tooling

- Migrations are SQL files in `packages/db/migrations`, named `NNNN_<what>.sql` and applied in name order, each once, each in its own transaction (`migrate()` in `packages/db/src/migrate.ts`, under an advisory lock). Applied names are recorded in `schema_migrations`.
- `npm run db:migrate` / `npm run db:status` from the repository root (status exits 3 when migrations are pending). `deploy.sh` runs `node packages/db/src/cli.ts migrate` from the new release, with the backend's settings, before switching. Every service refuses to start while migrations are pending (`assertMigrated`).
- Never edit a released migration; add a new one. Update `packages/db/src/schema.ts` (Kysely types) in the same change, then the data modules that use the columns, and `tools/mongo-to-postgres/src/convert.ts` if old MongoDB data maps to the change.
- A file is sent with the simple query protocol, so it may hold several statements. Statements that can't run in a transaction (`CREATE INDEX CONCURRENTLY`, `ALTER TYPE ... ADD VALUE` before 12) don't belong in these files: ask the user how they want them run.

## Rules

1. **Back up first:** `pg_dump -Fc` (or a snapshot) before any production migration that rewrites data. Confirm with the user that it exists and where. Never run a production migration without their explicit go-ahead.
2. **Rollback-safe:** `rollback.sh` doesn't undo migrations, so the previous release must keep working on the new schema. Add columns nullable or with a default, add tables, add indexes; drop or rename only in a later release, once no live code uses the old shape (**expand → migrate → contract**).
3. **Locks:** most `ALTER TABLE` forms take an `ACCESS EXCLUSIVE` lock. Adding a nullable column or one with a constant default is instant; adding a `NOT NULL` constraint, a foreign key or a `CHECK` scans the table (add `NOT VALID`, then `VALIDATE CONSTRAINT` in a later migration). Index builds on the big history tables block writes for their duration: check the size first and tell the user the expected time.
4. **Batched backfills:** for large tables, update in key ranges with progress, not one statement over millions of rows. A backfill that can't finish in one transaction goes in a script (like the migration tool), not a migration file, and must be resumable and idempotent.
5. **Validation:** after a data change, run checks (counts, sample rows, invariants such as "every faction's latest history entry matches its presence row") and report the numbers. Check query plans (`EXPLAIN (ANALYZE, BUFFERS)`) for the API's hot queries before and after an index change.
6. **Ids:** primary keys are the `object_id` domain (24 lowercase hex) with `DEFAULT new_object_id()`. Keep that for new record tables; the API and the frontend rely on the format.

## Postgres rules

General Postgres guidance (indexes, connections, locking, data access, monitoring) is in the vendored `supabase-postgres-best-practices` skill: read its rule files when designing a schema, an index or a hot query. Where it doesn't fit this project, these win:

- **Primary keys** stay the 24-hex `object_id` (rule 6 above), not `bigint identity` or UUIDv7 (`schema-primary-keys`). They're already time-ordered, like the UUIDv7 it recommends.
- **Paging:** the public API's page numbers are part of the 6.x contract, so it keeps offset paging (`backend/src/data/pg.ts`). Use keyset paging for internal scans: scripts, backfills, the migration tool.
- **Prepared statements:** node-postgres sends unnamed statements unless a query has a `name`, so there's nothing to turn off. Its `{ prepare: false }` tip is for postgres.js. We don't run PgBouncer.
- **Row Level Security** (`security-rls-*`): not used. The API is public and read-only, and accounts are checked in the backend. `security-privileges` still applies.
- **Idempotent constraints** (`schema-constraints`): migrations run once, in order, recorded by `@elitebgs/db`, so plain `ALTER TABLE ... ADD CONSTRAINT` is right. Never edit an applied migration.
- **Timeouts:** `openDatabase` sets `statement_timeout` to 60 s per connection. Change it there, not with `ALTER SYSTEM`.

## Testing

`packages/db/test/db.test.ts` checks the migrations apply once and in order, and that a failing one rolls back. A migration that changes data gets its own test: load rows (`loadRows` from `@elitebgs/db/testing`) including old-shape and edge-case data into a fresh schema, migrate, and assert the result. Every package's tests run on a fresh schema with all migrations applied, so a broken migration fails them all. When a change alters what the listener writes, the replay test (`eddn_listener/test/replay.test.ts`) and the table fixtures (`test/fixtures/db`, rebuilt with `tools/fixtures/build.js` or `npm run fixtures -w tools/mongo-to-postgres`) must change with it.

## MongoDB → PostgreSQL

Sites still on MongoDB move with `tools/mongo-to-postgres` (`docs/ops/migrate-from-mongodb.md`). It reads MongoDB only, writes into an empty migrated database, keeps ids, merges duplicate natural keys (newest wins), skips orphans, derives `left` faction history entries, and reports unknown fields instead of storing them. Its `copy.test.ts` must keep reproducing `test/fixtures/db` from `test/fixtures/mongo`.

## PostgreSQL server upgrades

Major versions change the on-disk format: `pg_upgradecluster` on Debian, or dump and restore, with a backup first (steps in `docs/ops/versions.md`). Record the production version there.

## Reporting

For each migration: what changes, the table sizes and expected duration and locks, the rollback plan, the validation results, and the exact command the user runs in production.
