---
name: node-architecture
description: Architecture of the Elite BGS Node services - how services, the shared @elitebgs/db package, data modules, routes, config, errors, health, shutdown and logging fit together, the principles new structure follows (drawn from Node.js Best Practices), and the phase 3 architecture procedure. Use at the start of phase 3 and for any phase 3 work, when adding a service, package or module, moving code between services or into a shared package, designing error handling, shutdown, logging or retries, or when asked where code should live.
---

# Node architecture

Phase 3 of the modernisation is architecture work. **Start phase 3 here**: read this skill, then follow "Starting phase 3" below. TypeScript style is in the `typescript` skill; the database in `db-migrations`; deployment in `deploy-vps`.

## Reference

[Node.js Best Practices](https://github.com/goldbergyoni/nodebestpractices) (goldbergyoni/nodebestpractices) is the outside reference: read its sections on project structure, error handling, code patterns, testing, going to production and security when making a phase 3 decision. It is licensed CC-BY-SA-4.0: link to it and record our own decisions here in our own words, never copy its text into this Apache-2.0 repository.

## What is decided (keep it)

- **Services by job:** `backend` (read-only API, accounts), `eddn_listener` (the only writer of BGS data), `tick_listener` (the only writer of ticks), `guild_bot`, plus the dev-only `dev_proxy`. One writer per kind of data keeps concurrency in one place.
- **One shared service package:** `@elitebgs/service` holds what every service's skeleton needs: `loadConfig` (the `.env` files and systemd credential, zod validation, exit naming missing keys) with the `httpEnv`/`bugsnagEnv`/`bool`/`requireWhen` schema pieces, `createReporter` (Bugsnag), `listenHttp`/`closeHttp`, and `Lifecycle` plus `InFlight`. Its `./env` entry (`loadEnv`, no dependencies) is for tools and the Vite config.
- **Fail fast at start-up, shut down on SIGTERM** (decided 2026-12-21): each `index.ts` runs `lifecycle.start(...)`: the database check (`checkDatabase`: reachable, no pending migrations) comes before the HTTP port opens, and any failure exits 1 so systemd retries. Each resource registers `lifecycle.onShutdown(name, step)` as it opens; on SIGTERM or SIGINT the steps run in reverse (stop taking work, wait for `InFlight` work, close HTTP, Redis, the pool) within a 20 s deadline. A second signal exits at once.
- **One shared database package:** `@elitebgs/db` holds the schema types, migrations, connection, transactions, the configs row, tick helpers and test helpers. Code shared by two or more services goes into a workspace package like it, not into copies.
- **Data modules are the only code that queries** (`src/data/*.ts`). Callers pass and get plain typed objects, never query builders. This is what let the move to PostgreSQL leave routes and the journal alone; keep it that way for any storage change.
- **Config is read once** from the environment in each service's `config.ts`, validated with zod; startup fails naming missing keys, never values. Nothing else reads `process.env`.
- **The API contract is the OpenAPI spec**, validated at the edge (`validateQuery`); cross-parameter rules throw `BadRequestError`; production 5xx bodies say only `Internal Server Error`.
- **Writes are transactions** (`inTransaction`, retried on insert races and deadlocks), and every query in a data module goes through `queryRunner` so it joins the current one.
- **Two kinds of error** (decided 2026-12-21): operational errors are `OperationalError` subclasses from `@elitebgs/service` (`BadRequestError`, `NotFoundError`, `UnavailableError`), answered with their `status` and logged; the listener's `MessageRejected` is a counted outcome, not an error. Anything else is a programmer error: don't catch it locally; the lifecycle's `uncaughtException`/`unhandledRejection` handlers log, report and exit 1 so systemd restarts a clean process.
- **Structured logs with pino** (decided 2026-12-21): each service's `src/log.ts` `logger`, JSON lines with `level`, `service`, `version` and context fields (pass objects: `logger.info({ tick }, 'New tick')`, errors as `{ err }`). Add a redaction path in `redactPaths` for anything secret or personal before logging it. No `console` in services.
- **Bounded work in the EDDN listener** (decided 2026-12-21: drop and count): a `WorkQueue` runs `EDDN_CONCURRENCY` messages at once (kept below the pool size, checked at start-up) with up to `EDDN_QUEUE_LIMIT` waiting; more are dropped, counted in `/health` and logged once per spell. Shutdown drains the queue.
- **The journal is split by component** (decided 2026-12-21): `eddn_listener/src/journal/` holds `checks`, `systems`, `factions`, `conflicts`, `stations` and `compare` modules taking a `JournalContext` (data, clock, source); the `Journal` class in `index.ts` only orders them inside one transaction. New message handling goes in the module it concerns.
- **Every service has `GET /health`** on localhost, used by `deploy.sh` and `healthcheck.sh`.
- **CPU-heavy work leaves the event loop:** chart PNG conversion runs in a child process.
- **Backend query functions** (decided 2026-12-21): each public list endpoint's work (query string → filter → data module → history limit) is a function in `backend/src/api/` (`listFactions`, `listSystems`, `listStations`, `listTicks`). The routes in `routes/elite_bgs_api/v6/index.ts` only validate, cache (`cacheResponses`, one middleware) and answer; the chart generator calls the same functions in process. An MCP server can call them too.
- **Branded record ids** (decided 2026-12-21): `FactionId`, `SystemId`, `StationId` and `UserId` from `@elitebgs/db`, through the schema, the records and every data module; text becomes an id only through `toId()`. See the `typescript` skill.
- **Logs go to stdout** and so to journald; no log files.

## Principles for new structure

Our reading of the reference, applied to this code:

1. **Structure by component, then by layer.** A component is a business area (factions, systems, stations, ticks, accounts). Inside it: the entry layer (Express route, EDDN message handler, bot command) only translates input and output; the logic layer decides; the data layer stores. Express `req`/`res`, zeromq and discord.js types stay in the entry layer.
2. **Share through packages with small public APIs,** not through relative imports across services.
3. **Two kinds of error.** Operational errors (bad input, a lost connection, a duplicate key) are expected: handle them where it makes sense, map them to a response or a retry, and log them. Programmer errors (a broken invariant) are not: log and let the process exit, and systemd restarts it. Use a small typed error hierarchy, one central Express error handler, and handlers for `unhandledRejection` and `uncaughtException` that log, then exit.
4. **Shut down cleanly on SIGTERM:** stop taking new work, finish or abandon in-flight work within a deadline, close the HTTP server, pool, Redis and sockets, then exit. systemd sends SIGTERM on stop and restart.
5. **Structured logs:** one line of JSON per event with a level and context (service, message type, ids), so journald output can be searched. Never log secrets, sessions or commander details.
6. **Validate at every boundary,** and only there: config, HTTP, EDDN messages, the tick feed, Discord interactions, the MongoDB migration tool's input.
7. **Test components through their real entry points** against the compose PostgreSQL (as the API and replay tests do), with unit tests for logic that has many cases.
8. **Measure before optimising,** and keep the measurement in the PR (as the presence-filter fix did).

## Known gaps (phase 3 candidates)

Checked 2026-12-21 against master; confirm each before acting.

- **Redis:** optional and off by default (decided 2026-12-21: it stays optional).

The full list, with the proposed decisions and PR order, is in `docs/design/architecture.md`.
- **Upstream issues:** the elite-kode/elitebgs issues triaged as real (several involve the database move: #252, #234, #375, #239) are phase 3 work, each fixed with a test and cross-linked upstream. At the end of phase 3, report which issues can be closed and which are service restoration or not actionable.

## Starting phase 3

1. Read this skill, the `typescript` skill and the reference's relevant sections.
2. Confirm the known gaps against the code as it is now, and add any found since.
3. Collect the upstream issues queued for phase 3.
4. Write the plan as `docs/design/architecture.md`: each decision with its reason, the alternatives considered and the order of PRs. One concern per PR, small enough to review, with tests green and no API snapshot changes unless the PR says why.
5. Agree the plan with the user before starting the first PR.
6. As decisions land, move them from "Known gaps" to "What is decided" here, and update CLAUDE.md.
