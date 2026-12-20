# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Elite BGS tracks the Elite Dangerous background simulation (factions, systems, stations, conflicts, ticks) and keeps their full history. It serves the elitebgs.app website and a public REST API. This is the `vanderaj/elitebgs` fork (`upstream` = `elite-kode/elitebgs`).

## Repository layout

Six separate npm packages, each with its own `package.json` and lockfile (no workspaces yet), plus `openapi/` (the API spec and its Redocly tooling; the backend reads its bundle at runtime) and `shared/` (`load-env.js`, and `shared/charts/`: chart data and ECharts options in dependency-free TypeScript with `.ts` import extensions, imported by the frontend as `@charts` and imported as-is by the backend on Node 26; the frontend's lint, format, typecheck and Vitest runs cover it). Run `npm i` inside each package. Each package pins its Node major in `.node-version` (CI reads it with `node-version-file`). Packages move to Node 26 (current LTS) as they are upgraded.

| Package | Role | Dev port | Prod port |
|---|---|---|---|
| `dev_proxy` | Dev only. Single entry point at `localhost:3010`: `/api`, `/auth`, `/frontend` → backend, everything else → frontend | 3010 | — |
| `backend` | Express REST API, Discord OAuth login, sessions, Redis cache | 3011 | 4011 |
| `frontend` | Vue 3 + Vuetify 4 + Pinia SPA in strict TypeScript, built with Vite (dev server on 3012). No Node server in production: nginx serves `dist/`. Every page of the old Vue 2 site has been ported | 3012 | — |
| `eddn_listener` | ZeroMQ subscriber to EDDN (`tcp://eddn.edcd.io:9500`). The **only writer** of system/faction/station data | 3013 | 4013 |
| `tick_listener` | socket.io 4 client to `https://tick.edcd.io/` (the only tick source), stores ticks in the `ticktimesv4` collection (model `tick_times_v5.js` in the other services, `src/data/ticks.ts` here; unique on `time`); backfills from `/api/ticks` after every (re)connect | 3014 | 4014 |
| `guild_bot` | discord.js 14 bot. Backend POSTs `/new-member` to it (bearer `GUILD_BOT_SECRET`, body `{ id }`) when a new user signs up and `GUILD_BOT_ENABLED` is set; it also gives joining members the user role | 3015 | 4015 |

### Data flow

EDDN → `eddn_listener/src/journal.ts` (`Journal.trackSystem`; messages checked against the zod schemas in `src/eddn/messages.ts`; filters on the `configs` document's `time_offset` and the black/white/version software lists) → MongoDB `elite_bgs` → read-only `backend` API → `frontend` (Pinia stores in `frontend/src/stores/*` call it through the typed client in `src/api/client.ts`, generated from the OpenAPI bundle; `/auth/*` calls are in `src/api/auth.ts`).

Each collection has a current-state record (`ebgs_systems_v5`, `ebgs_factions_v5`, `ebgs_stations_v5`) plus append-only history (`ebgs_history_*_v5`). Updates must keep both in sync. Recent fixes in git log cover cases where history was written but the master record wasn't.

The natural keys are unique (faction `name_lower`, system `system_address`, station `market_id`): the listener handles messages concurrently, and `journal.inTransaction` retries a transaction that loses an insert race (E11000). Faction presences are only updated when the system message itself was accepted (not older than the system record), and are written per entry (`setFactionPresence`/`removeFactionPresence`), never by rewriting the faction: big factions are present in 1,500+ systems. Systems with no BGS factions or with government Prison (prison megaships) are rejected as `no-bgs-factions`. Faction history entries hold only that system's data; when a faction leaves a system the listener writes a `left: true` entry there (influence 0, no states). Never store a faction's whole system list in history: it once made up 99% of the collection. The API caps each history list at 10,000 entries (`backend/src/modules/utilities/history_limit.ts`) and answers 400 beyond that.

`eddn_listener/src/spansh/import.ts` (`npm run import:spansh`) seeds a database from Spansh's `galaxy_populated` dump: `src/spansh/convert.ts` turns each record into FSDJump/Docked-shaped messages and feeds them through the same `trackSystem` (`new Journal({ source: 'Spansh', trustedSource: true })` sets `updated_by`; newer data in the DB wins; shard with `--shard k/N`). New Spansh display names go in the convert.ts tables; unknown values are counted, never stored. Steps: `docs/ops/seeding.md`.

### Backend structure

Everything is under `backend/src/` (`index.ts` starts it); migrations are in `backend/migrations/*.ts`.

- `server.ts` wires everything: session (stored in Mongo via connect-mongo), passport-discord, then routes under `/auth/*`, `/frontend`, `/api/ebgs/v6/{factions,systems,stations,ticks}` (`/api/ebgs/v5/*` answers 410 Gone), `/api/chartgenerator`, `/api/ingameids`.
- `routes/elite_bgs_api/v6/*.ts` hold the public API. Its contract is the OpenAPI 3.1 spec in `openapi/` (split YAML, bundled to the committed `openapi/dist/openapi.json`). `modules/openapi` loads the bundle, serves it at `/api/ebgs/v6/openapi.json` (swagger-ui at `/api/ebgs/v6/docs`), and validates every public route's query string against it (`validateQuery(operationId)`: 400 for a bad known parameter, unknown parameters ignored). Cross-parameter rules stay in the routes and throw `HttpError(400, ...)` (`modules/utilities/http_error.ts`). Production 5xx responses carry only `Internal Server Error`.
- Routes never call Mongoose: every query and aggregation pipeline lives in `src/data/*.ts` (`findFactionsPage`, `findSystemsPage`, `listUsersPage`, ...; the models are in `src/data/models.ts`). Routes turn query strings into plain filter objects (helpers in `routes/elite_bgs_api/v6/query.ts`) and get plain objects back, so a later database change touches only `data/`.
- API versioning is Semantic Versioning with only the major in the path. `info.version` in `openapi/openapi.yaml` is the single source: `modules/openapi` exports `version`/`major`, refuses to start if a path's major differs, and every `/api` response carries `API-Version`. Patch = docs and fixes, minor = additions, major = breaking (new `/vN` path). Record each change in `openapi/CHANGELOG.md`. The API version stays 6.0.0 until the user says to bump it. The application has its own Semantic Version (9.0.0: set in every `package.json`; each service's `src/version.ts` reads it); the two are independent. Database collection names keep their `v5` suffix: they are storage, not the API.
- `/api` has CORS for any origin and its own per-IP rate limit (`API_RATE_LIMIT` per minute, draft-8 `RateLimit` headers); `/auth` and `/frontend` have `ACCOUNT_RATE_LIMIT`.
- `routes/chart_generator.ts` draws the website's charts from `shared/charts` with ECharts server-side rendering (SVG) and converts them to PNG with `@resvg/resvg-js` in a child process per image (`modules/charts/svg-to-png.ts`; `format=svg` returns the SVG). Its data comes from its own public API, called on the request's local socket.
- `modules/utilities/rediscache.ts` is an optional Redis cache (`REDIS_ENABLED`); routes use it through `objCache()`.

### Duplicated code across services

Mongoose models, `db.ts`, `bugsnag.ts` and `index.ts` are **copied** into each service, not shared. A change to a model (e.g. `ebgsFactionV5`) usually has to be made in `backend/src/data/models.ts` *and* `eddn_listener/src/data/models.ts` (and others that hold a copy). Check every package with `grep -rl <model> */src/data`.

## Configuration and secrets

- Every service loads settings once, from the environment, in its `config.ts` (dev_proxy: `config.js`), validated with zod (startup fails naming missing keys, never values). Nothing else reads `process.env` or a secrets file; `secrets.js` is gone.
- `shared/load-env.js` (required by relative path) fills `process.env` from `$CREDENTIALS_DIRECTORY/secrets.env` (systemd), then `<service>/.env`, then the root `.env`, without overriding variables already set. `.env.example` documents every variable.
- Browser values are `VUE_APP_*` only (public), read by the Vite build.
- Server and runtime versions (dev, CI, a new host) and the MongoDB upgrade steps are in `docs/ops/versions.md`.
- Production (`docs/ops/deploy.md`, files in `deploy/`): a hardened systemd unit per service (user `elitebgs`, `LoadCredential=secrets.env:/etc/elitebgs/credentials/<service>.env`, code in `/opt/elitebgs/current`), nginx serving `frontend/dist` and proxying `/api`, `/auth`, `/frontend` (CSP and security headers live in `deploy/nginx/snippets/`), and POSIX `sh` scripts (`build-release.sh` tarball, `deploy.sh` with health check and automatic rollback). The site can sit under a path of a shared domain: build with `VUE_APP_BASE_PATH=/elitebgs/` (frontend code builds backend URLs with `sitePath()` from `src/api/base.ts`, never a bare `/api`), set `PUBLIC_URL` with the same path, and nginx strips the prefix (`proxy_redirect`/`proxy_cookie_path` add it back), so the backend never knows its path. Every service listens on `HOST` (default 127.0.0.1) and `PORT`; each has `GET /health`, which nginx doesn't expose. Run `deploy/check.sh` (shellcheck, `systemd-analyze`, `nginx -t`) after changing `deploy/`.
- The backend's `PUBLIC_URL` (required in production, https only) is the site's address: it builds the Discord OAuth callback and the server URL in the served OpenAPI spec. The chart generator calls its own API on the request's local socket address, not a configured host. dev_proxy's `processVars.js` holds its targets.
- MongoDB needs the `configs` document; the listener rejects every message when `whitelisted_software` is empty (seed uses `['.*']`). The listener writes each message's master and history records in one transaction (`mongoose.connection.transaction()` with `transactionAsyncLocalStorage`, set in its `db.js`), so MongoDB must be a replica set (the dev compose runs a single-node one). Write any new listener queries inside that callback so they join the transaction.

## Commands

```bash
# Local MongoDB 9.0 (replica set, auth) + Redis 8, bound to 127.0.0.1; init creates the app user and configs doc
docker compose -f dev/compose.yaml --env-file .env up -d --wait

npm run start:dev                 # backend, eddn_listener, frontend, guild_bot, tick_listener (node --watch)
npm run start:dev:backend         # one service; likewise :frontend, :eddn_listener, :guild_bot, :tick_listener
npm start --prefix dev_proxy      # then browse http://localhost:3010
npm run lint --prefix <package>   # eslint . (every package; backend uses ESLint 10 flat config)
npm run format:check --prefix backend   # Prettier 3, run separately from ESLint

# OpenAPI spec: lint, re-bundle, and fail if openapi/dist/openapi.json is stale (CI runs this)
npm run check --prefix openapi    # after npm ci in openapi/; npm run bundle --prefix openapi after editing the YAML

# backend tests: Vitest + supertest against the elite_bgs_test database (needs the compose MongoDB)
cd backend && npm test
npx vitest run test/api-v6.test.js -t "by name"   # single file / test
npx vitest run -u                                  # accept intended snapshot changes

# listener tests: replay the EDDN sample into elite_bgs_test_listener and compare with test/fixtures/db
cd eddn_listener && npm test
# tick_listener tests: against a local socket.io server and elite_bgs_test_tick
cd tick_listener && npm test
# guild_bot tests: Discord is stubbed; elite_bgs_test_guild
cd guild_bot && npm test

# frontend (in frontend/): Vite dev server on :3012 (proxies /api, /auth, /frontend to :3011; or use dev_proxy :3010)
npm run dev | npm test | npm run build | npm run lint | npm run format:check
npm run api:generate   # after an OpenAPI change: regenerate src/api/schema.d.ts (CI runs api:check)
npm run lint:html      # html-validate on index.html and the .vue templates
npm run test:a11y      # Playwright + axe (WCAG 2.2 AA): build, preview, every route in both themes; npx playwright install chromium first

# Rebuild fixtures from a fresh EDDN sample
node tools/eddn-capture/capture.js --minutes 30 --out /tmp/c.ndjson.gz   # after npm ci in tools/eddn-capture
node tools/fixtures/build.js --capture /tmp/c.ndjson.gz
```

Tests: `backend/test/helpers/app.ts` boots the real app with `NODE_ENV=production`, resets `elite_bgs_test` from `test/fixtures/db/*.json` (Extended JSON produced by replaying `test/fixtures/eddn/bgs-sample.ndjson` through the real listener), fakes only `Date` at the fixture capture time, and `loginAs()` creates a user plus signed session cookie. The listener's `test/replay.test.ts` must reproduce the fixtures exactly; it sets `journal.now` rather than faking `Date`, because a frozen global clock breaks Mongoose 8+'s replica-set monitoring. `api-v6.test.ts` checks every response against the OpenAPI spec (`checkResponse`, strict: unknown fields fail) as well as snapshotting it; `chart-data.test.ts` checks the chart builders against the data the old Highcharts generator sent (`test/fixtures/charts/legacy-series.json`), and `chart-generator.test.ts` checks the rendered PNG/SVG responses. CI (`.github/workflows/ci.yml`) runs lint, the OpenAPI check, `deploy/check.sh`, backend, eddn_listener, tick_listener and guild_bot tests against `dev/compose.yaml`, frontend unit tests (Vitest, happy-dom), API-type freshness, typecheck and build with a bundle secret check, HTML validation and the Playwright accessibility run, npm audit (blocking for upgraded packages, report-only for the rest), gitleaks and CodeQL.

Code style: one root Prettier config (`prettier.config.mjs`, trailing commas) and `.editorconfig`; ESLint per package. The services are being converted to TypeScript (phase 2, `ts-convert` skill), `tick_listener`, `guild_bot`, `eddn_listener` and `backend` so far (dev_proxy is last): strict TypeScript ES modules that Node 26 runs directly by stripping types (`node src/index.ts`, no build step; `tsc` only type-checks, `npm run typecheck`), `.ts` extensions in relative imports, settings from the root `tsconfig.base.json` and `eslint.config.base.mjs`, and database access only through `src/data/*`. The services not yet converted are CommonJS with `'use strict'`. Every source file carries the header "Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay" with the Apache-2.0 notice.

## Modernization in progress

A planned overhaul is under way. Respect these decisions when changing code:

- Target the latest Node LTS, MongoDB, Redis, Vue 3 + Vite + Vuetify 4 + Pinia, and **Apache ECharts** instead of Highcharts (browser and server-side rendering). The frontend is rewritten in TypeScript as part of the Vue 3 move. Backend services are upgraded in JS first, then converted to TS in a later phase. After that comes architecture work (shared models/config package, reliability).
- **systemd replaces pm2** (done: pm2 and the frontend's Express server are gone). Production is a Debian 13 VPS; dev runs the services with `npm run start:dev`.
- Secrets move from `secrets.js` to validated environment config. A gitignored `.env` is acceptable for local dev for now. The target is **SOPS** (age keys) for dev, CI and the VPS.
- **EDDB is dead.** Delete EDDB API code, docs and references rather than preserving them.
- The API is to be made publicly usable, with an **OpenAPI 3.1** spec covering every endpoint (replacing Swagger 2) and an **MCP server** built on top of it.
- Every change should look for and fix security issues, and keep the end-user docs (the About, Guide and API pages in `frontend/src/pages`) and the README matching what the site does.

Project skills for these workflows live in `.claude/skills/`: dev-stack, secrets-config, deploy-vps, dep-upgrade, db-migrations, api-tests, openapi, vue3-migration, accessibility, ts-convert, mcp-server, bgs-eddn, security-sweep, user-docs.
