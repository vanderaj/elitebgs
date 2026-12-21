---
name: dep-upgrade
description: Upgrade dependencies, runtimes or databases in Elite BGS safely, one package and one major version at a time, with changelog review, code fixes, tests and audit. Use for any npm upgrade, Node/PostgreSQL/Redis version bump, replacing a deprecated library, fixing npm audit findings, or planning the upgrade order for a service.
---

# Dependency upgrades

## Rules

- **One logical upgrade per commit:** one library's major jump (or a tight group that must move together, like `vue` + `vue-router` + `pinia`), in one package. Easy to review and easy to bisect.
- **Step majors one at a time** when the library has migration guides per major (discord.js 12→13→14, express 4→5, Kysely 0.x minors, which may break). Read each guide.
- **Find the current versions; don't assume them.** Run `npm view <pkg> version` / `npm view <pkg> versions --json | tail`, and check the Node release schedule and PostgreSQL/Redis support policies on the web. Your knowledge of "latest" may be stale.
- Check the **safety net** first: the characterization/API tests for the affected area must exist and pass before the upgrade (see `api-tests`). If they don't exist, write them first, or tell the user that you can't verify the change.
- Prefer **removing** a dependency over upgrading it when the platform covers it: `request`/`request-promise-native`/`axios` → global `fetch`, `body-parser` → `express.json()`, `moment` → `Intl`/`date-fns`, `lodash` → native where it's trivial, `dotenv` → `node --env-file`, `cross-env` → not needed once systemd/env files exist.
- Never add a dependency from a git URL or personal fork (`webpack-bugsnag-plugins` currently does this). Find the maintained package or drop it.

## Procedure for each upgrade

1. `npm outdated` and `npm audit --omit=dev` in the package. Note the starting state.
2. Read the changelog and migration guide for every major you cross. List the breaking changes that apply, and find each one in this code with `grep`.
3. `npm install <pkg>@<version>`. Keep the lockfile and commit it.
4. Fix the code for each breaking change. Watch for:
   - Kysely: pre-1.0, so a minor can change types or builder methods; run every package's typecheck and tests. pg: check `connectionString` handling (it overrides separate user/password, which is why `openDatabase` parses the URL) and type parsers (bigint comes back as a string).
   - redis 4+: promise API, explicit `await client.connect()`, `url` instead of host/port.
   - express 5: path-to-regexp syntax, async errors propagate, `req.query` is a getter.
   - passport 0.6+: `req.logout(cb)`, session regeneration on login.
   - connect-pg-simple: the `sessions` table is created by a migration (`createTableIfMissing: false`); check its expected columns (`sid`, `sess`, `expire`) still match.
   - socket.io-client: the client major must match the server (tick.edcd.io). Check what the server speaks before jumping.
   - zeromq 6: async iterator API (`new zmq.Subscriber()`).
   - discord.js 14: intents, `GatewayIntentBits`, builders, REST v10.
5. Run lint, tests, and a `dev-stack` smoke test of the affected service.
6. `npm audit` again. Record any remaining advisories with the reason (no fix available, dev-only, not reachable).
7. Commit with a message that names the version jump and the breaking changes handled.

## Runtime and database upgrades

- **Node:** set `engines.node` and `.nvmrc`/`.node-version` in each package, run CI on that version, and use the same major in `deploy-vps`.
- **PostgreSQL:** major upgrades change the on-disk format (`pg_upgradecluster` or dump and restore; `docs/ops/versions.md`). Back up (`pg_dump -Fc`) before upgrading production, and tell the user it's their call.
- **Redis:** check whether production will run Redis or Valkey, and that the client supports it.

## Reporting

After each upgrade, report the versions before and after, the breaking changes handled, test results, and remaining audit items.
