# Phase 3: architecture plan

Status: agreed 2026-12-21, with the four choices below decided by the user.

Phases 1 and 2 upgraded every dependency, rewrote the frontend, converted the services to strict TypeScript and moved storage to PostgreSQL. Phase 3 improves how the Node services are put together: shared code, start-up and shutdown, errors, logs, and the two biggest modules. It doesn't change the public API. The 14 open upstream issues (listed at the end) come after it, on the cleaner base.

The frontend, the OpenAPI spec and `@elitebgs/db`'s schema are out of scope, except where a step below names them. The MCP server is a later stage; this plan only keeps its options open.

## Where things stand

What is already decided is in the `node-architecture` skill ("What is decided"): one service per job with a single writer of each kind of data, `@elitebgs/db` as the shared database package, data modules as the only code that queries, zod config read once, the OpenAPI spec validated at the edge, transactions with retry, `/health` on every service, logs to journald.

The services are small: backend 3,800 lines, eddn_listener 2,900, tick_listener 450, guild_bot 480, `@elitebgs/db` 1,000.

## Findings

Checked against `master` on 2026-12-21.

1. **The service skeleton is copied four times.** `index.ts` (HTTP server start, port or pipe, listen errors) is the same in backend, eddn_listener, tick_listener and guild_bot. `bugsnag.ts` is byte-identical in all four. `db.ts` differs only in comments and whether it handles SIGINT. Every `config.ts` repeats `HOST`, `PORT`, `BUGSNAG_*` and the PostgreSQL settings, with its own copy of the `bool` helper and the Bugsnag rule. `version.ts` is copied too. `shared/load-env.js` is the only shared piece, and it is still CommonJS JavaScript.
2. **No service refuses to start on a bad database.** Every service calls `void connectDb()`: a pending migration or an unreachable database is logged and reported, and the service runs on regardless. CLAUDE.md says they refuse to start; in production `deploy.sh` migrates first, which hides the gap, but a manual start or a rollback past a migration would run against the wrong schema.
3. **Nothing shuts down cleanly when systemd stops a service.** systemd sends SIGTERM (with `TimeoutStopSec=30`). The listeners and the bot handle only SIGINT, by closing the pool and exiting at once; the backend handles neither. In-flight EDDN messages, HTTP requests and Discord calls are cut off mid-way. Their transactions roll back, so no data is corrupted, but the work is lost and errors reach Bugsnag on every deploy.
4. **The EDDN listener has no limit on work in progress.** Each message starts a transaction without waiting for the previous ones (`listener.ts`, about 20 messages a second), against a pool of 10 connections. If PostgreSQL slows down, pending messages pile up in memory with nothing to bound them, and nothing reports it.
5. **`journal.ts` is 870 lines, and `#trackJump` alone is about 400.** One method updates the system, its factions, their presence, conflicts and three kinds of history. Upstream issues #252 (allegiance changes ignored) and #234 (0-influence entries) both land in it.
6. **Error handling is uneven.** The backend has `HttpError` and one central handler per environment. The listeners use plain `Error` plus `MessageRejected`. Unhandled rejections and uncaught exceptions are left to Node's default (crash without a log line of ours) unless Bugsnag is on.
7. **Logs are unstructured.** About 75 `console` calls across the services, plus morgan in the backend: no levels, no context fields, so journald output can't be filtered by service component, message type or id.
8. **API caching is repeated in every route.** Each of the four `/api/ebgs/v6` routes hashes the URL, looks it up, and stores the result itself.
9. **The chart generator calls its own API over HTTP.** `routes/chart_generator.ts` fetches `/api/ebgs/v6/...` on the request's local socket. That spends the caller's API rate limit, adds a network hop and a second JSON round trip, and fails if the socket address isn't reachable from the process (a Unix socket, for example).
10. **Ids are interchangeable.** Every record id is a 24-hex `string`, so a faction id passed where a system id belongs type-checks.

## Decisions proposed

Each decision names what it fixes, the reason, and what else was considered. The four marked **Decided** were the user's choice, on 2026-12-21.

### D1. A shared service package, `@elitebgs/service`

A new workspace package `packages/service`, used by all four services, holding the skeleton they copy today:
- `loadConfig(name, schema)`: loads `.env` files and the systemd credential (the `load-env.js` logic, converted to TypeScript), validates, and exits naming the missing keys. Schema pieces for `HOST`/`PORT`, Bugsnag and booleans.
- Error reporting: Bugsnag start and `reportError`, with the redaction rules in one place.
- `startHttp(app, settings)`: the listen, port-or-pipe and listen-error handling.
- The lifecycle in D2 and D3, and the logger in D5.

`@elitebgs/db` stays separate: the migration tool and the fixture builder use it without being services. dev_proxy uses only `loadConfig` and `startHttp`.

Considered: leaving the copies (each fix needs making four times, and they have already drifted); folding it all into `@elitebgs/db` (mixes two concerns, and the tools would pull in Express and Bugsnag).

### D2. Start-up checks fail fast

A service checks its database at start (reachable, no pending migrations) and **exits non-zero** if either fails, before it takes any work. systemd restarts it after `RestartSec=5`, so a database that is still starting gets retried, and `deploy.sh`'s health check catches a release that can't start. The listeners connect to EDDN or tick.edcd.io, and the bot logs in to Discord, only after the check passes. This makes CLAUDE.md's claim true.

Considered: running on and reporting through `/health` (today's behaviour; it lets a service work against the wrong schema).

### D3. Clean shutdown on SIGTERM and SIGINT

The lifecycle runs registered steps in order:
1. Stop taking work: close the HTTP server to new connections; close the EDDN socket; disconnect from tick.edcd.io; destroy the Discord client.
2. Finish in-flight work: wait for the listener's queue (D6) and open HTTP requests.
3. Close the pool and Redis.
4. Exit 0.

Each service waits at most 20 seconds, inside systemd's 30, then exits 1. A second signal exits at once. The lifecycle has its own tests, and each service gets one that sends SIGTERM mid-message and checks nothing is lost or left open.

### D4. Two kinds of error

In `@elitebgs/service`, a small hierarchy for operational errors (expected failures that are handled, logged and answered or retried): a base `OperationalError` with `status` and `expose`, subclassed for bad input, not found and dependency down. The backend's `HttpError` becomes one of these. The listener's `MessageRejected` stays: a rejected message is a counted outcome, not an error.

Programmer errors (broken invariants, `TypeError`s) aren't caught locally. Handlers for `unhandledRejection` and `uncaughtException` log them, report them to Bugsnag if it's on, run the shutdown with a short deadline, and exit 1, so systemd restarts a clean process.

### D5. Structured logs — **Decided: pino**

One JSON line per event to stdout (journald), with level, service and context (component, message type, ids), and redaction of secrets, cookies, sessions and commander details. An access log for the backend replaces morgan. In development, logs print readably.

Recommended: **pino** (with pino-http for the backend, and pino-pretty in development only). It is the most widely used structured logger for Node, fast, maintained, and redacts by path.

Considered: a small hand-written JSON logger (no dependency, but we'd maintain levels, redaction and HTTP logging ourselves); winston (heavier and slower, no gain here).

### D6. A bounded work queue in the EDDN listener — **Decided: drop and count**

Messages go through a queue that runs at most N at once (default 8, below the pool's 10, so the pool always has room; configurable). `/health` reports the queue length and the totals.

When the queue is full, either:
- **(a) drop the message and count it** (chosen). EDDN is lossy by design, the same data arrives again from other players, and memory stays bounded.
- **(b) pause reading from the socket** until there is room. ZeroMQ then buffers up to its high-water mark and drops there, so the effect is similar with less visibility.

### D7. Split the journal by component

`journal.ts` becomes a `journal/` folder: message checks (software, timestamp, schema), systems, factions and presence, conflicts, stations, and the history comparisons. The `Journal` class stays the entry point and keeps the order of writes inside one transaction. **No behaviour change:** the replay test must reproduce the fixtures exactly, and the listener's other tests pass unchanged. #252 and #234 are then fixed in the faction module, each with a test.

### D8. Backend: one cache middleware, and query functions shared by routes and charts

- The API cache becomes one middleware on the `/api/ebgs/v6` routes, keyed the same way. Behaviour is unchanged, including passing through when Redis is off or down.
- Each list endpoint's "query string → result" step (`findFactionsPage` plus its filter building and history limit) moves from the route into a query function, e.g. `api/factions.ts`. The route only adapts HTTP to it.
- The chart generator calls those functions directly instead of fetching its own API (finding 9). The API tests, snapshots and the chart tests prove the data is unchanged.

These query functions are also what an in-process MCP server would call. Whether the MCP server calls them in process or uses the HTTP API is decided at the MCP stage.

### D9. Branded ids — **Decided: yes, after the journal split**

Give each kind of id its own type in `@elitebgs/db`'s schema (`FactionId`, `SystemId`, `StationId`, `UserId`, ...) so that mixing them is a compile error. It costs nothing at run time, but touches the schema types, every data module, the record types and their tests: about one large PR, mechanical but wide.

Recommended: **do it**, after D7 (so the journal is split first) and before the upstream issues. Several of those (#375, #252, #109) add code that passes faction, system and station ids around.

Considered: not branding, and relying on parameter names (today's state).

### D10. Fail-fast on an unreachable database at start — **Decided: exit on both**

D2 exits when the database can't be reached at start. The alternative is to exit only on pending migrations (a definite fault) and keep running while the database is unreachable, as now, reporting it through `/health` and reconnecting on the next query.

Recommended: **exit on both.** systemd's restart does the retrying, the behaviour is the same for every failure, and a service never looks "up" without its database.

## Order of work

One concern per PR, tests green, no API snapshot changes unless the PR says why. Each PR updates CLAUDE.md, the skills and the docs it affects, and moves its finding from "Known gaps" to "What is decided" in the `node-architecture` skill.

1. **`@elitebgs/service` and the lifecycle** (D1, D2, D3, D10; done in PR 1): the package with config loading, error reporting, HTTP start, start-up checks and shutdown, adopted by all four services; `shared/load-env.js` moves into it. Adds tests for the lifecycle and a SIGTERM test per service.
2. **Errors and logs** (D4, D5; done in PR 2): the operational error hierarchy, process-level handlers, pino in place of `console` and morgan.
3. **Listener queue** (D6) and its `/health` counters (done in PR 3).
4. **Journal split** (D7), with no behaviour change (done in PR 4).
5. **Backend query functions** (D8; done in PR 5): cache middleware, query functions, chart generator in process.
6. **Branded ids** (D9; done in PR 6).
7. **Phase 3 close** (done in PR 7): a security sweep (the `security-sweep` skill), docs and CLAUDE.md pass, and the report of which upstream issues are closed and which remain.

## Outcome (2026-12-21)

Phase 3 is complete: D1–D10 landed in PRs #34, #36, #37, #39, #40 and #41, and the closing sweep in #42. The sweep found and fixed four issues (login CSRF through a missing OAuth state, the OAuth code in logs and crash reports, a session surviving logout, and unbounded inflation of EDDN frames); `npm audit` reports none.

None of the upstream issues below was closed by phase 3: it changed structure, not behaviour. All 14 are still valid against the code, and each now has an obvious home (the table's last column). #373 is half done: the dead EDDB links were removed in phase 1, and what remains is the replacement links. The 17 closable issues (10 completed, 7 not planned or belonging to BGSBot or the live site) were closed upstream on 2026-12-21.

## After phase 3: the upstream issues

Open on elite-kode/elitebgs, each to be fixed with a test and cross-linked there:

| Issue | Change | Lands in |
|---|---|---|
| #252 allegiance and government changes ignored | listener updates them from accepted messages | `eddn_listener/src/journal/factions.ts` |
| #234 factions with 0 influence | ignore 0-influence entries; clean up existing rows with a data migration | `eddn_listener/src/journal/factions.ts`, migration |
| #375 minor faction filter on stations | `faction`/`factionId` parameters | `backend/src/api/stations.ts` and `data/stations.ts`, OpenAPI (minor version) |
| #239 search anywhere in a name | `contains` search with a trigram index | migration, backend data modules, OpenAPI |
| #109 expansion targets | new endpoint and panel | a query function in `backend/src/api/`, frontend |
| #150 charts drawn up to today for a past range | end the series at the range end | `shared/charts` |
| #373 dead EDDB links | links to Inara, EDSM and Spansh by id (the dead links are already gone) | frontend |
| #295 no tick for 24 hours | toolbar warning (text and icon) | frontend |
| #222 state chip colours by type | colour by category | frontend, `shared` state categories (with #123) |
| #123 categorise states | state category table | `shared`, frontend |
| #220 typed chart time ranges | custom period with typed dates | frontend |
| #181 updated time in conflicts tables | show the last update | frontend |
| #145 systems trending up or down | influence-change column | frontend |
| #65 government and allegiance columns | add the columns | frontend |

The admin-area issues (#125, #127, #128, #129) are tracked in the fork as #32, #29, #30 and #31, and planned separately.
