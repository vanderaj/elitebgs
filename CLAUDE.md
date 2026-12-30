# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Elite BGS tracks the Elite Dangerous background simulation (factions, systems, stations, conflicts, ticks) and keeps their full history. It serves the elitebgs.app website and a public REST API. This is the `vanderaj/elitebgs` fork (`upstream` = `elite-kode/elitebgs`).

## Repository layout

npm workspaces with one root lockfile (`npm ci` at the root; run a package's scripts with `-w <package>`): seven services, `packages/db` (`@elitebgs/db`: the PostgreSQL schema, migrations, connection, transactions and test helpers every service uses), `packages/service` (`@elitebgs/service`: config loading, logging, operational errors, error reporting, HTTP start and close, and the start-up and shutdown lifecycle every service uses), `tools/mongo-to-postgres` (copies an old MongoDB site into PostgreSQL, keeping ids) and `tools/eddn-capture`, plus `openapi/` (the API spec and its Redocly tooling; the backend reads its bundle at runtime) and `shared/` (`shared/charts/`: chart data and ECharts options in dependency-free TypeScript with `.ts` import extensions, imported by the frontend as `@charts` and imported as-is by the backend on Node 26; the frontend's lint, format, typecheck and Vitest runs cover it). The root `.node-version` pins Node 26 (CI reads it with `node-version-file`). `@elitebgs/db` is linked into `node_modules` and run from source (Node strips its types too, because its real path is outside `node_modules`).

| Package | Role | Dev port | Prod port |
|---|---|---|---|
| `dev_proxy` | Dev only. Single entry point at `localhost:3010`: `/api`, `/auth`, `/frontend` → backend, `/mcp` → mcp, everything else → frontend | 3010 | — |
| `backend` | Express REST API, Discord OAuth login, sessions, optional Redis cache | 3011 | 4011 |
| `frontend` | Vue 3 + Vuetify 4 + Pinia SPA in strict TypeScript, built with Vite (dev server on 3012). No Node server in production: nginx serves `dist/`. Every page of the old Vue 2 site has been ported | 3012 | — |
| `eddn_listener` | ZeroMQ subscriber to EDDN (`tcp://eddn.edcd.io:9500`). The **only writer** of system/faction/station data | 3013 | 4013 |
| `tick_listener` | socket.io 4 client to `https://tick.edcd.io/` (the only tick source), stores ticks in the `ticks` table (unique on `time`, through `saveTicks` in `@elitebgs/db`); backfills from `/api/ticks` after every (re)connect | 3014 | 4014 |
| `guild_bot` | discord.js 14 bot. Backend POSTs `/new-member` to it (bearer `GUILD_BOT_SECRET`, body `{ id }`) when a new user signs up and `GUILD_BOT_ENABLED` is set; it also gives joining members the user role | 3015 | 4015 |
| `mcp` | MCP server (`@modelcontextprotocol/server` v2, spec 2026-07-28; 2025 clients served statelessly): Streamable HTTP at `/mcp` (`src/index.ts`) and stdio (`src/stdio.ts`). Reads only the public API over HTTP (`MCP_API_URL`, typed client in `src/api/client.ts` from its own generated `schema.d.ts`), passing each client's IP in `X-Forwarded-For` so the API's per-IP limit applies per client. Tools in `src/tools/` (`TOOL_OPERATIONS`/`EXCLUDED` in `index.ts`; `test/coverage.test.ts` fails when a spec operation has neither) | 3016 | 4016 |

### Data flow

EDDN → `eddn_listener/src/journal/` (`Journal.trackSystem` in `index.ts`, which runs `checks.ts`, then `systems.ts`, `factions.ts`, `conflicts.ts` or `stations.ts` in one transaction, comparing with stored data through `compare.ts`; messages checked against the zod schemas in `src/eddn/messages.ts`; filters on the `configs` row's `time_offset` and the black/white/version software lists) → PostgreSQL `elite_bgs` → read-only `backend` API → `frontend` (Pinia stores in `frontend/src/stores/*` call it through the typed client in `src/api/client.ts`, generated from the OpenAPI bundle; `/auth/*` calls are in `src/api/auth.ts`).

Each kind has a current-state table (`systems`, `factions` with `faction_presence`, `stations`) plus append-only history (`system_history`, `faction_history`, `station_history`). Updates must keep both in sync. Record ids are 24 lowercase hex characters (domain `object_id`, default `new_object_id()`: 8 hex digits of creation time plus a counter), the same form the MongoDB ObjectIds had, so ids survived the move. In TypeScript each kind has its own branded type (`FactionId`, `SystemId`, `StationId`, `UserId` from `@elitebgs/db`), so mixing them is a compile error; a request's text becomes one only through `toId()`. Lists inside a record (a system's factions and conflicts, states, aliases) are `jsonb` in the API's shape; station services are a `text[]` of names. History rows don't repeat the names of what they belong to (the API joins them in).

Station markets come from EDDN's `commodity/3` (`eddn_listener/src/journal/markets.ts`, data in `src/data/markets.ts`): `markets` holds each known station's latest market (keyed by `market_id`, with a snapshot of the owner's states and the system's security, government and population when it was seen) and `market_commodities` its rows, by `commodities` id (seeded from FDevIDs; unknown symbols are added without a name). A newer message replaces the whole market, there is no market history, idle commodities (no demand, stock or flags) aren't stored, and the listener deletes markets not reported for 30 days every hour. Markets of unknown stations (carriers, construction sites) are rejected.

Installations (orbital, undockable; often a conflict's stake) have their own `installations` table with no history, unique on (`system_id`, `name_lower`). The listener records them from `fsssignaldiscovered` messages (`Journal` `#trackSignals`, signal type `Installation`) and from conflict stakes (`findAssetsAtStake` in `conflicts.ts`, which also gives the owner, updated only from a newer message); `seen_in` says which (`signal` means identified). Logged-in commanders can also set the owner to a faction in the system (`PUT /frontend/installations/:id/owner`, `backend/src/data/installation_owners.ts`): `controlling_minor_faction_source` says `conflict` or `commander`, the newest report wins either way, and each commander change is kept in `installation_owner_changes` (who, what it replaced) for the admin page to revert. They are never deleted: the API leaves out one whose name matches a station in its system, so a conflict side's `installation_id` always resolves. Spansh has none.

The natural keys are unique (faction `name_lower`, system `system_address`, station `market_id`): the listener handles messages concurrently (a `WorkQueue` from `@elitebgs/service`: `EDDN_CONCURRENCY` at once, default 8, below the pool's 10; up to `EDDN_QUEUE_LIMIT` waiting, default 500; more are dropped and counted in `/health`'s `queue`, since EDDN repeats itself), and `inTransaction` (in `@elitebgs/db`) retries a transaction that loses an insert race (23505) or deadlocks. Faction presences are only updated when the system message itself was accepted (not older than the system record), and are written one `faction_presence` row at a time (`setFactionPresence`/`removeFactionPresence`; `position` keeps the API's order): big factions are present in 1,500+ systems. Systems with no BGS factions or with government Prison (prison megaships) are rejected as `no-bgs-factions`. A faction listed with 0 influence counts as absent (the game lists some after they've gone), unless it controls the system (new colonies) or is in a conflict. Faction history entries hold only that system's data; when a faction leaves a system the listener writes a `left: true` entry there (influence 0, no states). Never store a faction's whole system list in history: it once made up 99% of the data. The API caps each history list at 10,000 entries (`backend/src/modules/utilities/history_limit.ts`) and answers 400 beyond that.

`eddn_listener/src/spansh/import.ts` (`npm run import:spansh`) seeds a database from Spansh's `galaxy_populated` dump: `src/spansh/convert.ts` turns each record into FSDJump/Docked-shaped messages and feeds them through the same `trackSystem` (`new Journal({ source: 'Spansh', trustedSource: true })` sets `updated_by`; newer data in the DB wins; shard with `--shard k/N`). New Spansh display names go in the convert.ts tables; unknown values are counted, never stored. Steps: `docs/ops/seeding.md`.

### Backend structure

Everything is under `backend/src/` (`index.ts` starts it). Schema migrations are SQL files in `packages/db/migrations` (`npm run db:migrate`; `deploy.sh` runs them; services exit at start-up with any pending, or with PostgreSQL unreachable).

- `server.ts` wires everything: session (stored in the `sessions` table via connect-pg-simple), passport-discord, then routes under `/auth/*`, `/frontend`, `/api/ebgs/v6/{factions,systems,stations,installations,ticks,expansion-targets,powerplay,markets,health}` (`/api/ebgs/v5/*` answers 410 Gone), `/api/chartgenerator`, `/api/ingameids`.
- `routes/elite_bgs_api/v6/index.ts` holds the public API's routes; each one only validates, caches and answers, and the work (query string → filter → data module → history limit) is a query function in `src/api/` (`listFactions`, `listSystems`, `listStations`, `listInstallations`, `listTicks`, `listExpansionTargets`, `listMarkets`, `getMarketStats`; the expansion rules are pure functions in `modules/bgs/expansion.ts`), which the chart generator calls too. Its contract is the OpenAPI 3.1 spec in `openapi/` (split YAML, bundled to the committed `openapi/dist/openapi.json`). `modules/openapi` loads the bundle, serves it at `/api/ebgs/v6/openapi.json` (swagger-ui at `/api/ebgs/v6/docs`), and validates every public route's query string against it (`validateQuery(operationId)`: 400 for a bad known parameter, unknown parameters ignored). Cross-parameter rules live in the query functions and throw `BadRequestError` (the operational errors in `@elitebgs/service`: `BadRequestError` 400, `NotFoundError` 404, `UnavailableError` 503, all `OperationalError` with `status` and `expose`; one error handler answers them, and logs anything 5xx in full). Production 5xx responses carry only `Internal Server Error`.
- Routes never touch the database: every query lives in `src/data/*.ts` (Kysely; `findFactionsPage`, `findSystemsPage`, `listUsersPage`, ...; shared paging and id helpers in `src/data/pg.ts`). Query functions turn query strings into plain filter objects (helpers in `src/api/query.ts`) and get plain objects back. An id filter goes through `validIds()` first: a malformed id would fail the `object_id` domain check, so it matches nothing instead. Optional fields that are null are left out of API responses, as MongoDB left them unset.
- API versioning is Semantic Versioning with only the major in the path. `info.version` in `openapi/openapi.yaml` is the single source: `modules/openapi` exports `version`/`major`, refuses to start if a path's major differs, and every `/api` response carries `API-Version`. Patch = docs and fixes, minor = additions, major = breaking (new `/vN` path). Record each change in `openapi/CHANGELOG.md`. Every PR also adds a short entry to the root `CHANGELOG.md` (application changes, grouped by topic and service, citing the PR); describe vulnerabilities only in general terms, never where they are or how to trigger them. The API version is 6.1.0 (in development; the user decides when it changes again). The application has its own Semantic Version (9.0.0: set in every `package.json`; each service's `src/version.ts` reads it); the two are independent. The table names are storage, not the API.
- `/api` has CORS for any origin (no credentials) and its own per-IP rate limit (`API_RATE_LIMIT` per minute, draft-8 `RateLimit` headers); `/auth` and `/frontend` have `ACCOUNT_RATE_LIMIT`, no CORS, and CSRF protection without tokens (`modules/security/csrf.ts`: state changes only from the site itself, by `Sec-Fetch-Site` or Origin, and JSON bodies only; logout is a POST). The session cookie is `__Host-`/`__Secure-` prefixed on https (`session_cookie.ts`).
- `routes/chart_generator.ts` draws the website's charts from `shared/charts` with ECharts server-side rendering (SVG) and converts them to PNG with `@resvg/resvg-js` in a child process per image (`modules/charts/svg-to-png.ts`; `format=svg` returns the SVG). Its data comes from the API's query functions, in process, in the JSON form the API sends (helpers that tests import without the database are in `modules/charts/series.ts`).
- `modules/utilities/rediscache.ts` is an optional Redis cache (`REDIS_ENABLED`, off by default: PostgreSQL answers the filtered queries in under a second without it); the public list routes use it through one middleware, `cacheResponses` (200 JSON responses keyed by a hash of the URL; errors never cached), and Redis going down only means cache misses.

### Shared and duplicated code

The schema types (`packages/db/src/schema.ts`), connection, migrations, transactions, settings row and tick helpers are shared through `@elitebgs/db`. The service skeleton comes from `@elitebgs/service`: each service's `config.ts` calls `loadConfig` with its schema, `bugsnag.ts` wraps `createReporter`, `db.ts` opens the pool and exports `checkDatabase()` (reachable, no pending migrations) and `closeDb`, and `index.ts` runs `new Lifecycle(...).start()`: the database check before the HTTP port opens, any start-up failure exits 1 (systemd retries), and each resource registers an `onShutdown` step, run in reverse on SIGTERM/SIGINT (in-flight work tracked with `InFlight` finishes first; 20 s deadline). An uncaught exception or unhandled rejection is a programmer error: the lifecycle logs it, reports it (Bugsnag's own handlers are off), and shuts down with exit 1 within 5 s. Logs: each service's `src/log.ts` exports `logger` (pino, one JSON line per event on stdout for journald, `LOG_LEVEL`, secrets, cookies, sessions, the EDDN uploader id and secret query values such as the OAuth `code` redacted); services never call `console` (the Spansh importer and `db` CLI print to the terminal), Express apps use `accessLog(logger)` before their routes (no `/health` lines), `npm run start:dev` pipes through pino-pretty, and each service's Vitest config sets `LOG_LEVEL=silent` (the process tests set `info`). Each service has its own data module (`src/data/*`), which is the only code that queries. A schema change means a new migration plus `schema.ts`, then the data modules that use the columns (`grep -rl <column> */src/data packages/db/src`), and the migration tool's converters if old MongoDB data maps to it.

The listener's data module (`eddn_listener/src/data/listener.ts`) does what the old Mongoose schemas did: lowercases the fields stored in lower case, leaves undefined values out of updates, and drops fields a table doesn't have. The journal works on plain records (`src/data/records.ts`).

## Configuration and secrets

- Every service loads settings once, from the environment, in its `config.ts`, validated with zod (startup fails naming missing keys, never values). Nothing else reads `process.env` or a secrets file; `secrets.js` is gone.
- `loadEnv` (`@elitebgs/service/env`; `loadConfig` calls it) fills `process.env` from `$CREDENTIALS_DIRECTORY/secrets.env` (systemd), then `<service>/.env`, then the root `.env`, without overriding variables already set. `.env.example` documents every variable.
- Browser values are `VUE_APP_*` only (public), read by the Vite build.
- Server and runtime versions (dev, CI, a new host) and the PostgreSQL upgrade steps are in `docs/ops/versions.md`.
- Production (`docs/ops/deploy.md`, files in `deploy/`): a hardened systemd unit per service (user `elitebgs`, `LoadCredential=secrets.env:/etc/elitebgs/credentials/<service>.env`, code in `/opt/elitebgs/current`), nginx serving `frontend/dist` and proxying `/api`, `/auth`, `/frontend` (CSP and security headers live in `deploy/nginx/snippets/`), and POSIX `sh` scripts (`build-release.sh` tarball, `deploy.sh` with health check and automatic rollback). The site can sit under a path of a shared domain: build with `VUE_APP_BASE_PATH=/elitebgs/` (frontend code builds backend URLs with `sitePath()` from `src/api/base.ts`, never a bare `/api`), set `PUBLIC_URL` with the same path, and nginx strips the prefix (`proxy_redirect`/`proxy_cookie_path` add it back), so the backend never knows its path. Every service listens on `HOST` (default 127.0.0.1) and `PORT`; each has `GET /health`, which nginx doesn't expose. The admin page's Health tab reads them through the backend's admin-only `GET /frontend/health` (`modules/health/services.ts` and `overview.ts`: addresses from `EDDN_LISTENER_URL`, `TICK_LISTENER_URL`, `GUILD_BOT_URL`, `MCP_URL`; only fields each service is known to report are passed on); the public `GET /api/ebgs/v6/health` (and the MCP `get_service_health` tool) gives only each service's status and the last EDDN message and tick times, cached 30 s. Who may use each `/auth/user` and `/frontend` route is listed in `backend/test/access.test.ts`, which fails for a route it doesn't list. Run `deploy/check.sh` (shellcheck, `systemd-analyze`, `nginx -t`) after changing `deploy/`.
- The backend's `PUBLIC_URL` (required in production, https only) is the site's address: it builds the Discord OAuth callback and the server URL in the served OpenAPI spec. dev_proxy's targets (backend :3011, Vite :3012) are constants in its `src/config.ts`.
- Every service takes `POSTGRES_URL` (plus `POSTGRES_USER`/`POSTGRES_PASSWORD`, or none for Unix-socket peer authentication, and optional `POSTGRES_SCHEMA`, `POSTGRES_MAX_CONNECTIONS`), parsed by `postgresEnv`/`databaseSettings` from `@elitebgs/db`. pg would let a connection string override a separate user and password, so `openDatabase` parses the URL itself.
- Migration 0002 seeds the singleton `configs` row; the listener rejects every message when `whitelisted_software` is empty (the default is `{.*}`). The listener writes each message's master and history records in one transaction: `inTransaction(db, fn)` keeps it in AsyncLocalStorage and `queryRunner(db)` returns it, so every query in a data module must go through `queryRunner` to join.

## Commands

```bash
# Local PostgreSQL 19, bound to 127.0.0.1 (POSTGRES_PORT if 5432 is taken); init creates the app role.
# Add --profile redis for the optional Redis 8 cache (then REDIS_ENABLED=true)
docker compose -f dev/compose.yaml --env-file .env up -d --wait
npm ci                            # all workspaces, from the root
npm run db:migrate                # apply packages/db/migrations (db:status lists pending ones)

npm run start:dev                 # backend, eddn_listener, frontend, guild_bot, mcp, tick_listener (node --watch)
npm run start:dev:backend         # one service; likewise :frontend, :eddn_listener, :guild_bot, :mcp, :tick_listener
npm start -w dev_proxy            # then browse http://localhost:3010
npm run lint                      # eslint in every workspace (or -w <package>); ESLint 10 flat config
npm run format:check              # Prettier 3, run separately from ESLint; npm run typecheck likewise

# OpenAPI spec: lint, re-bundle, and fail if openapi/dist/openapi.json is stale (CI runs this)
npm run check -w openapi          # npm run bundle -w openapi after editing the YAML

# Tests use the compose PostgreSQL, each package in its own schema (test_backend, test_eddn_listener, ...)
npm test -w packages/db           # migrations, ids, transactions, fixture load/dump
# backend tests: Vitest + supertest
cd backend && npm test
npx vitest run test/api-v6.test.js -t "by name"   # single file / test
npx vitest run -u                                  # accept intended snapshot changes

# listener tests: replay the EDDN sample and compare with the table fixtures in test/fixtures/db
cd eddn_listener && npm test
# tick_listener tests: against a local socket.io server
cd tick_listener && npm test
# guild_bot tests: Discord is stubbed
cd guild_bot && npm test
# mcp tests: tools against a fake API, the HTTP app on a real port, coverage of the spec
cd mcp && npm test
npm run api:generate -w mcp   # after an OpenAPI change (CI runs api:check), as for the frontend
# migration tool tests: also need the compose MongoDB (--profile migrate up -d)
npm test -w tools/mongo-to-postgres
npm run fixtures -w tools/mongo-to-postgres   # rewrite test/fixtures/db from the old MongoDB fixtures (ids kept)

# frontend (in frontend/): Vite dev server on :3012 (proxies /api, /auth, /frontend to :3011; or use dev_proxy :3010)
npm run dev | npm test | npm run build | npm run lint | npm run format:check
npm run api:generate   # after an OpenAPI change: regenerate src/api/schema.d.ts (CI runs api:check)
npm run lint:html      # html-validate on index.html and the .vue templates
npm run test:a11y      # Playwright + axe (WCAG 2.2 AA): build, preview, every route in both themes; npx playwright install chromium first

# Rebuild fixtures from a fresh EDDN sample (replays into the throwaway schema `fixtures`; new ids, so backend snapshots change)
node tools/eddn-capture/capture.js --minutes 30 --out /tmp/c.ndjson.gz
node tools/fixtures/build.js --capture /tmp/c.ndjson.gz
```

Tests: `backend/test/helpers/app.ts` boots the real app with `NODE_ENV=production`, recreates the `test_backend` schema (`freshSchema`) and loads `test/fixtures/db/<table>.json` (table rows; produced by replaying `test/fixtures/eddn/bgs-sample.ndjson` through the real listener, and copied once from the old MongoDB fixtures by the migration tool, which kept the ids), fakes only `Date` at the fixture capture time, and `loginAs()` inserts a user plus a session row and returns a signed cookie. The listener's `test/replay.test.ts` must reproduce the fixtures exactly (ids compared by what they name); it sets `journal.now` rather than faking `Date`. The migration tool's `copy.test.ts` checks that the old MongoDB fixtures (`tools/mongo-to-postgres/test/fixtures/mongo`) become exactly `test/fixtures/db`. `api-v6.test.ts` checks every response against the OpenAPI spec (`checkResponse`, strict: unknown fields fail) as well as snapshotting it; `chart-data.test.ts` checks the chart builders against the data the old Highcharts generator sent (`test/fixtures/charts/legacy-series.json`), and `chart-generator.test.ts` checks the rendered PNG/SVG responses. CI (`.github/workflows/ci.yml`) runs lint, the OpenAPI check, `deploy/check.sh`, packages/db, backend, eddn_listener, tick_listener, guild_bot and mongo-to-postgres tests against `dev/compose.yaml`, frontend unit tests (Vitest, happy-dom), API-type freshness, typecheck and build with a bundle secret check, HTML validation and the Playwright accessibility run, npm audit (blocking for upgraded packages, report-only for the rest), gitleaks and CodeQL.

Code style: one root Prettier config (`prettier.config.mjs`, trailing commas) and `.editorconfig`; ESLint per package. Every service is strict TypeScript (phase 2, done; style and rules in the `typescript` skill): strict TypeScript ES modules that Node 26 runs directly by stripping types (`node src/index.ts`, no build step; `tsc` only type-checks, `npm run typecheck`), `.ts` extensions in relative imports, settings from the root `tsconfig.base.json` and `eslint.config.base.mjs`, and database access only through `src/data/*`. `tools/fixtures` and `tools/eddn-capture` stay JavaScript (`tools/mongo-to-postgres` is TypeScript like the services). Every source file carries the header "Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay" with the Apache-2.0 notice.

## Modernization in progress

A planned overhaul is under way. Respect these decisions when changing code:

- Target the latest Node LTS, PostgreSQL (moved from MongoDB in December 2026; `tools/mongo-to-postgres` moves old sites, `docs/ops/migrate-from-mongodb.md`), Redis, Vue 3 + Vite + Vuetify 4 + Pinia, and **Apache ECharts** instead of Highcharts (browser and server-side rendering). The frontend was rewritten in TypeScript as part of the Vue 3 move (done; `vue-frontend` skill). Backend services are upgraded in JS first, then converted to TS in a later phase. Phase 3, the architecture work, is done (`docs/design/architecture.md`, outcome at the end; follow the `node-architecture` skill for new structure). Next are the 14 upstream issues in that plan's table.
- **systemd replaces pm2** (done: pm2 and the frontend's Express server are gone). Production is a Debian 13 VPS; dev runs the services with `npm run start:dev`.
- Secrets move from `secrets.js` to validated environment config. A gitignored `.env` is acceptable for local dev for now. The target is **SOPS** (age keys) for dev, CI and the VPS.
- **EDDB is dead.** Delete EDDB API code, docs and references rather than preserving them.
- The API is to be made publicly usable, with an **OpenAPI 3.1** spec covering every endpoint (replacing Swagger 2) and an **MCP server** built on top of it (done: `mcp/`; a new or changed API operation needs a tool or an `EXCLUDED` reason there).
- Squadron strategies (the Squadron page's advice for supported and enemy factions) are data in `frontend/src/strategies/bgs.json` (format in the `README.md` beside it), paraphrased from the user's BGS guide: add or change strategies there, not in code. `src/utils/squadron.ts` only decides which situation applies.
- Every change should look for and fix security issues, and keep the end-user docs (the About, Guide and API pages in `frontend/src/pages`) and the README matching what the site does.

Project skills for these workflows live in `.claude/skills/`: dev-stack, secrets-config, deploy-vps, dep-upgrade, db-migrations, api-tests, openapi, vue-frontend, accessibility, typescript, node-architecture, mcp-server, bgs-eddn, security-sweep, user-docs, plus vendored skills that are not to be edited: `supabase-postgres-best-practices` (from Supabase, MIT; exceptions in db-migrations), and `vue-best-practices` and `create-adaptable-composable` (from vuejs-ai, MIT; exceptions in vue-frontend).
