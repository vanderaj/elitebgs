---
name: api-tests
description: Write and run Elite BGS tests (characterization tests that pin current API behaviour, API contract tests against the OpenAPI spec, service unit/integration tests, and Playwright end-to-end tests for the website). Use when adding or changing an endpoint, before and after any upgrade or refactor, when fixing a bug (add a regression test), or when asked about test coverage, flaky tests or CI test failures.
---

# Testing

## Stack

- **Vitest** for backend and service tests (and the frontend unit tests after the Vite move).
- **supertest** against the Express `app` (export the app without calling `listen`).
- **Real PostgreSQL** in a container (`dev-stack` compose, also in CI; Redis too for the backend's cache tests, which skip the live part when `.env` leaves `REDIS_ENABLED` off), not an in-memory stand-in, so behaviour matches the production server version. Each package recreates its own schema (`freshSchema` from `@elitebgs/db/testing`, e.g. `test_backend`) with all migrations applied, and loads the table fixtures in `test/fixtures/db`.
- **Playwright** for e2e. It replaces the Cypress stub in `frontend/tests/e2e`.
- Fixtures: realistic systems, factions, stations, history and ticks in `test/fixtures/`. Build them by trimming real API responses and journal events, not by inventing shapes.

## Characterization tests (do these first)

Before upgrading or refactoring a route, pin what it does **now**:

- For each endpoint under `/api/ebgs/v6/*`, `/api/chartgenerator`, `/api/ingameids`, `/frontend/*` and `/auth/*`, run requests that cover every query parameter documented in the route's JSDoc, plus pagination, `timeMin`/`timeMax`, empty results, bad input, and the `minimal`/history flags.
- Snapshot the response status, headers that matter and body shape (`toMatchSnapshot` with volatile fields such as `_id` and dates masked).
- If current behaviour is clearly a bug, keep the snapshot, add a `// BUG:` note and a separate failing `it.todo`, and tell the user. Don't silently "fix" behaviour during an upgrade.

## Contract tests

Once `openapi/` exists (see `openapi`), validate every response in the API tests against the spec (e.g. `jest-openapi`/`vitest-openapi`, or an Ajv check from the spec). A response that doesn't match is a failed test. Fix the code or the spec, whichever is wrong, and say which.

## EDDN listener tests

Feed recorded EDDN journal messages (`test/fixtures/eddn/*.json`) into the `trackSystem` logic directly, without ZeroMQ. Assert the resulting master **and** history documents, including the edge case where history is written but the master record isn't updated, plus old-game-version rejection and the software black/white list filtering.

## E2E (Playwright)

Run against the full local stack seeded with fixtures. Cover: home/search, the system, faction and station pages with their charts, tick display, API docs page, Discord login (stub the OAuth provider in test mode, never hit Discord), profile, and the admin pages guarded by role. Use role/label locators, not CSS. Collect traces on failure.

## Security tests (always add when relevant)

Authz on every admin and profile route (anonymous → 401/403, normal user → 403), NoSQL injection attempts (`{"$gt": ""}` in query/body), oversize/invalid params, open redirects on auth callbacks, rate-limit headers once they're added.

## Running

```bash
npm test                                  # in a package
npx vitest run path/to/file.test.ts -t "name"   # single test
npx playwright test e2e/system.spec.ts --headed
```

In CI: start the containers, seed, then run unit → API → e2e. Upload the Playwright report on failure.

Report test results with real output. If something can't run (e.g. no container runtime), say so.
