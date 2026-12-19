---
name: user-docs
description: Keep Elite BGS end-user and contributor documentation in step with what the site and API actually do, including the in-site About/Guide/Docs pages, the API overview, README, CONTRIBUTING and setup docs. Use after any change visible to users or contributors, such as UI behaviour, API routes or parameters, setup steps, config keys or deployment, and when removing features (e.g. EDDB).
---

# User and contributor docs

## Where the docs live

- **In-site, for players and API users:** `frontend/src/components/about/*` (About, Guide, Disclaimer, Privacy Policy, T&C) and `frontend/src/components/docs/*` (Elite BGS API overview/docs, BGS Bot docs). During and after the Vue 3 migration, these move with the frontend.
- **API reference:** generated from the OpenAPI spec (see `openapi`). Prose overviews must not contradict the spec.
- **Repo:** `README.md` (what the project is, links), `CONTRIBUTING.md` (local setup; currently stale: it still describes Angular, Node 12, per-service `secrets.js`). As the work progresses, split it into `docs/dev-setup.md` (Fedora 44 + Docker, see `dev-stack`), `docs/configuration.md` (env keys, SOPS, see `secrets-config`) and `docs/deployment.md` (Debian 13 + systemd, see `deploy-vps`).
- **MCP:** a page explaining how to connect an MCP client, the tools it offers, and the rate limits.

## Procedure

1. From the diff, list what a user or contributor would notice: new/removed pages, changed behaviour, new/renamed API params, new config keys, changed commands.
2. `grep` the doc locations above for every affected term (route paths, param names, page names, old commands, `secrets.js`, `pm2`, `Angular`, `EDDB`, `eddb`).
3. Update the text to describe the **current** behaviour, checked against the code or the running site, not against the old docs. Remove references to removed features outright. EDDB is dead, so delete its docs, routes and nav entries (no "historical" note).
4. Keep the Privacy Policy accurate when data handling changes (Discord profile fields stored, cookies, crash reporting, logs, rate-limit data). Flag these changes to the user, since they may have legal weight. Don't rewrite policy text without asking.
5. Commands and code in the docs must be copy-pasteable and tested. Run them, or say they weren't run.
6. Mention doc changes in the commit or PR description.

## Style

Plain language for players: short sentences and task-oriented headings ("Find a faction's history"). For API users: a working `curl` example per endpoint family, the base URL, pagination, rate limits and the error format. No marketing filler.
