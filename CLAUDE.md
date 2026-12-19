# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Elite BGS tracks the Elite Dangerous background simulation (factions, systems, stations, conflicts, ticks) and keeps their full history. It serves the elitebgs.app website and a public REST API. This is the `vanderaj/elitebgs` fork (`upstream` = `elite-kode/elitebgs`).

## Repository layout

Seven separate npm packages, each with its own `package.json` and lockfile (no workspaces yet). Run `npm i` inside each package.

| Package | Role | Dev port | Prod port |
|---|---|---|---|
| `dev_proxy` | Dev only. Single entry point at `localhost:3010`: `/api`, `/auth`, `/frontend` → backend, everything else → frontend | 3010 | — |
| `backend` | Express REST API, Discord OAuth login, sessions, Redis cache | 3011 | 4011 |
| `frontend` | Vue 2 + Vuetify 2 + Vuex SPA (Vue CLI/webpack), plus a tiny Express server that serves `dist/` with an SPA fallback | 3012 | 4012 |
| `eddn_listener` | ZeroMQ subscriber to EDDN (`tcp://eddn.edcd.io:9500`). The **only writer** of system/faction/station data | 3013 | 4013 |
| `tick_listener` | socket.io client to `https://tick.edcd.io/`, stores ticks in `tick_times_v5` | 3014 | 4014 |
| `guild_bot` | discord.js bot. Backend POSTs `/new-member` to it when a new user signs up (`companion_bot_endpoint`, when `discord_use` is set) | 3015 | 4015 |
| `tick_detector` | TypeScript, in-house tick detection (density clustering + socket.io). Not part of the root `start:dev` | env `PORT` | env `PORT` |

### Data flow

EDDN → `eddn_listener/schemas/journalv5.js` (`trackSystem`; filters on the `configs` document's `time_offset` and the black/white/version software lists) → MongoDB `elite_bgs` → read-only `backend` API → `frontend` (Vuex modules in `frontend/src/store/modules/*` call the API).

Each collection has a current-state record (`ebgs_systems_v5`, `ebgs_factions_v5`, `ebgs_stations_v5`) plus append-only history (`ebgs_history_*_v5`). Updates must keep both in sync. Recent fixes in git log cover cases where history was written but the master record wasn't.

### Backend structure

- `server.js` wires everything: session (stored in Mongo via connect-mongo), passport-discord, then routes under `/auth/*`, `/frontend`, `/api/ebgs/v5/{factions,systems,stations,ticks}`, `/api/chartgenerator`, `/api/ingameids`.
- `routes/elite_bgs_api/v5/*.js` hold the public API. Swagger 2 docs come from JSDoc comments in the route files plus `swaggerDefinitions/*`, assembled by `swagger.js`. They're served at `/api/ebgs/v5/docs` and `/api/ebgs/v5/api-docs.json`.
- `routes/chart_generator.js` builds Highcharts options on the server.
- `modules/utilities/rediscache.js` is an optional Redis cache (`redis_use`).

### Duplicated code across services

Mongoose models, `db.js`, `bugsnag.js` and `bin/start.js` are **copied** into each service, not shared. A change to a model (e.g. `ebgs_factions_v5`) usually has to be made in `backend/models` *and* `eddn_listener/models` (and others that hold a copy). Check every package with `grep -rl <model> */models`.

## Configuration and secrets

- Each JS service does `require('./secrets')`. `secrets.js` is gitignored (`secrets.*`), and the expected keys are documented in `CONTRIBUTING.md`. That file is partly stale: it still describes an Angular frontend. In current code, backend `secrets.js` also needs `session_secret`, `client_id`, `client_secret`, `discord_use`, `companion_bot_endpoint` and the `redis_*` keys.
- `processVars.js` (tracked) holds non-secret host/protocol per `NODE_ENV`. The backend's `host` builds the Discord OAuth callback URL.
- `tick_detector` instead uses `dotenv`/`process.env` (`ELITE_BGS_DB_*`, `BUGSNAG_*`, `PORT`). Note the existing typo `ELITE_BGS_DB_PASSWPRD` in `tick_detector/src/index.ts`.
- MongoDB needs an `elite_bgs` database with a single document in `configs` (schema in `CONTRIBUTING.md`), or `eddn_listener` won't behave.

## Commands

From the repo root (uses `npm-run-all`):

```bash
npm run start:dev            # backend, eddn_listener, frontend, guild_bot, tick_listener with nodemon
npm run start:dev:backend    # one service; likewise :frontend, :eddn_listener, :guild_bot, :tick_listener, :tick_detector
npm run lint:fix             # eslint --fix across services
```

`dev_proxy` is not in `start:dev`. Run `npm start --prefix dev_proxy` and browse `http://localhost:3010`.

Per package:

```bash
# JS services (backend, eddn_listener, guild_bot, tick_listener, dev_proxy)
npm run startdev             # nodemon with --inspect (debug ports 9129/9329/9529/9429)
npm run lint                 # eslint **/*.js

# frontend
npm run dev                  # vue-cli-service serve (hot reload, standalone)
npm run startdev             # build --watch + Express server on 3012
npm run buildprod
npm run test:unit -- tests/unit/<file>.spec.js   # Jest, single file
npm run test:e2e             # Cypress
npm run lint                 # lint:vue + lint:node (separate eslint configs)

# tick_detector
npm run build                # tsc
npm run startdev             # ts-node src/index.ts
npx jest <path-or-pattern>   # single test
```

There are effectively no tests yet. The frontend unit and e2e specs are unmodified Vue CLI samples. Production `start` scripts use pm2 (`process.json`).

Code style: Prettier + ESLint per package (`.prettierrc`, `.eslintrc*.js`). JS services are CommonJS with `'use strict'` and Apache-2.0 license headers.

## Modernization in progress

A planned overhaul is under way. Respect these decisions when changing code:

- Target the latest Node LTS, MongoDB, Redis, Vue 3 + Vite + Vuetify 3 + Pinia. The frontend is rewritten in TypeScript as part of the Vue 3 move. Backend services are upgraded in JS first, then converted to TS in a later phase. After that comes architecture work (shared models/config package, reliability).
- **systemd replaces pm2** on both dev (Fedora 44) and production (Debian 13 VPS).
- Secrets move from `secrets.js` to validated environment config. A gitignored `.env` is acceptable for local dev for now. The target is **SOPS** (age keys) for dev, CI and the VPS.
- **EDDB is dead.** Delete EDDB API code, docs and references rather than preserving them.
- The API is to be made publicly usable, with an **OpenAPI 3.1** spec covering every endpoint (replacing Swagger 2) and an **MCP server** built on top of it.
- Every change should look for and fix security issues, and keep the end-user docs in `frontend/src/components/{about,docs}` and the README matching what the site does.

Project skills for these workflows live in `.claude/skills/`: dev-stack, secrets-config, deploy-vps, dep-upgrade, db-migrations, api-tests, openapi, vue3-migration, ts-convert, mcp-server, bgs-eddn, security-sweep, user-docs.
