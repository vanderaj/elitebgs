---
name: dev-stack
description: Start, stop, seed, reset or check the local Elite BGS development stack on Fedora 44 (WSL), with MongoDB and Redis in Docker and the Node services in dev mode. Use when asked to run the app locally, bring up Mongo/Redis, seed the configs document, smoke-test services, or when a test or task needs a live database.
---

# Local dev stack (Fedora 44 on WSL2)

MongoDB and Redis run in containers via **Docker Desktop** (`docker` is on PATH from Windows). Nothing is installed natively. The Node services run on the host.

## Containers

The stack is defined in `dev/compose.yaml` at the repo root. If it doesn't exist yet, create it:

- `mongo`: the **same major version as production** (check `docs/ops/versions.md` if present, or ask). Bound to `127.0.0.1:27017` with a named volume `elitebgs-mongo`.
- `redis` (or `valkey`, matching production): bound to `127.0.0.1:6379` with `--requirepass` taken from `.env`.
- Always bind to `127.0.0.1`, never `0.0.0.0`. WSL2 can forward ports to the LAN.
- Mongo credentials come from `.env` (`MONGO_INITDB_ROOT_USERNAME`, `..._PASSWORD`) plus an app user created by an init script in `dev/mongo-init/`. Even in dev, run with auth enabled, so auth bugs show up locally.

```bash
docker compose -f dev/compose.yaml --env-file .env up -d
docker compose -f dev/compose.yaml ps
docker compose -f dev/compose.yaml logs -f mongo
docker compose -f dev/compose.yaml down          # keep data
docker compose -f dev/compose.yaml down -v       # wipe data: confirm with the user first
```

## Seeding

`eddn_listener` needs one document in `elite_bgs.configs` (schema in `CONTRIBUTING.md`). Seed it idempotently with `dev/seed/configs.json` and:

```bash
docker compose -f dev/compose.yaml exec -T mongo mongosh -u "$MONGO_APP_USER" -p "$MONGO_APP_PASSWORD" --authenticationDatabase elite_bgs elite_bgs --eval '...upsert...'
```

For API tests and UI work, a small fixture dataset (a few systems, factions, stations with history, ticks) lives in `dev/seed/fixtures/`. Load it with the seed script and never point it at a remote host.

## Services

Until the secrets migration is complete, services read `secrets.js`. Afterwards they read `.env`. See the `secrets-config` skill. Then:

```bash
npm run start:dev                 # all core services
npm start --prefix dev_proxy      # browse http://localhost:3010
```

`eddn_listener` connects to the **live EDDN firehose** and writes real data. For isolated work, start only the services you need.

## Smoke test

After bringing things up, check:

- `curl -s localhost:3011/api/ebgs/v5/ticks | head` returns JSON
- `curl -sI localhost:3010/` returns 200 from the frontend
- backend logs show Redis connected (if enabled) and no Mongo auth errors

Report what is running, its ports, and anything that failed, with the log lines.

## Notes

- systemd `--user` is degraded under WSL. Don't rely on systemd units locally unless the user has enabled systemd in `/etc/wsl.conf`. Production uses systemd (see `deploy-vps`).
- Stop only containers and processes you started.
