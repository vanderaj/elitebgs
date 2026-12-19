---
name: db-migrations
description: Plan, write, test and run MongoDB data and index migrations for Elite BGS (schema/model changes, Mongoose major upgrades, index builds, model consolidation, data fixes for history/master inconsistencies, and MongoDB server version upgrades). Use whenever a change alters stored document shapes, field names, indexes or collections, or needs a backfill or cleanup of production data.
---

# MongoDB migrations

Production data in `elite_bgs` is large and append-heavy (the `ebgs_history_*_v5` collections) and is written continuously by `eddn_listener` and `tick_listener`. Migrations must be safe to run while those writers are live, or must be explicitly scheduled with the writers stopped.

## Tooling

- A migration runner in the shared package, e.g. `migrate-mongo` or a small in-house runner. Either way, the applied migrations are recorded in a `migrations` collection, files are timestamped (`migrations/20270105-add-history-index.ts`), and each has `up` and, where possible, `down`.
- Migrations use the **native driver** (`db.collection(...)`), not Mongoose models. Models change over time and old migrations must still run.
- Run from CI/deploy (`deploy.sh` runs pending migrations before switching releases; see `deploy-vps`), or by hand: `npm run migrate:status`, `npm run migrate:up`.

## Rules

1. **Back up first:** `mongodump` (or a snapshot) before any production migration. Confirm with the user that it exists and where. Never run a production migration without their explicit go-ahead.
2. **Idempotent:** running a migration twice changes nothing the second time. Use filters that select only documents that haven't been migrated yet.
3. **Batched:** process large collections in batches (`_id` ranges, `bulkWrite` of 500–5000) with progress logging, not one giant `updateMany` that holds locks or blows the oplog. It must be resumable after interruption.
4. **Expand → migrate → contract** for shape changes: deploy code that reads both old and new shapes, then backfill, then deploy code that reads only the new shape, then remove the old fields in a later migration.
5. **Indexes:** `createIndex` builds online in modern MongoDB, but still check the size and build time. Define indexes in migrations, not via Mongoose `autoIndex` (turn `autoIndex` off in production). Check query plans (`explain('executionStats')`) for the API's hot queries before and after.
6. **Validation:** after `up`, run checks (counts, sample documents, invariants such as "every faction's latest history entry matches its master record") and report the numbers.

## Testing

Each migration has a test that loads a fixture (including old-shape and edge-case documents) into a throwaway database in the `dev-stack` Mongo, runs `up` (twice, for idempotency), asserts the result, and runs `down` where it exists. Before production, also do a dry run against a recent anonymised copy, or at least a full-size copy, if the user can provide one.

## Mongoose upgrade notes

Mongoose 5→8 changes defaults that affect stored data and queries: `strictQuery`, `_id` casting, `findOneAndUpdate` return/upsert defaults, removed paginate plugins. Check each with the characterization tests (see `api-tests`) and decide whether stored data needs a migration or only the code does.

## MongoDB server upgrades

One major at a time. Check `featureCompatibilityVersion` at each step, check that the driver supports the server, and take a backup before each step. Record the production version in `docs/ops/versions.md`.

## Reporting

For each migration: what changes, the estimated document count and duration, the rollback plan, the validation results, and the exact command the user runs in production.
