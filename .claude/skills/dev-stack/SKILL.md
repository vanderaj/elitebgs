---
name: dev-stack
description: Start, stop, seed, reset or check the local Elite BGS development stack on Fedora 44 (WSL), with PostgreSQL (and optionally Redis) in containers and the Node services in dev mode. Use when asked to run the app locally, bring up PostgreSQL/Redis, apply migrations, edit the configs row, smoke-test services, or when a test or task needs a live database.
---

# Local dev stack (Fedora 44 on WSL2)

PostgreSQL, and Redis when wanted, run in containers (`dev/compose.yaml`), with Docker Desktop or Podman (`podman-compose`, or `podman run` with the same settings when no compose works). Nothing is installed natively. The Node services run on the host.

## Containers

- `postgres`: the **same major version as production** (`docs/ops/versions.md`: PostgreSQL 19). Bound to `127.0.0.1:${POSTGRES_PORT:-5432}` with the named volume `postgres-data` (mounted at `/var/lib/postgresql`). `dev/postgres-init/01-app-role.sh` creates the application role (`POSTGRES_APP_USER`) that owns `elite_bgs` and its `public` schema, on a fresh volume only. On this machine 5432 may be taken by a Windows PostgreSQL: set `POSTGRES_PORT` and the port in `POSTGRES_URL`.
- `redis` (profile `redis`, optional): bound to `127.0.0.1:6379` with `--requirepass` from `REDIS_PASSWORD` in `.env` (the container refuses to start without one). The backend uses it only with `REDIS_ENABLED=true`; the backend's live cache test runs only then. `down` needs `--profile redis` to stop it.
- `mongo` (profile `migrate`): an unauthenticated, tmpfs MongoDB 9.0, only for the migration tool's tests. Start it with `--profile migrate`.
- Always bind to `127.0.0.1`, never `0.0.0.0`. WSL2 can forward ports to the LAN.

```bash
docker compose -f dev/compose.yaml --env-file .env up -d --wait
docker compose -f dev/compose.yaml ps
docker compose -f dev/compose.yaml logs -f postgres
docker compose -f dev/compose.yaml down          # keep data
docker compose -f dev/compose.yaml down -v       # wipe data: confirm with the user first
```

## Schema and settings

```bash
npm run db:migrate        # from the repo root: tables plus the default configs row
npm run db:status         # pending migrations, if any
docker compose -f dev/compose.yaml --env-file .env exec postgres sh -c 'psql -U "$POSTGRES_USER" elite_bgs'
```

`eddn_listener` reads the one `configs` row (columns in `CONTRIBUTING.md`); change it with SQL. Tests never use the development tables: each package recreates its own schema (`test_backend`, `test_eddn_listener`, ...) and loads `test/fixtures/db`. For real data, seed from Spansh (`docs/ops/seeding.md`) or copy an old MongoDB database with `tools/mongo-to-postgres`.

## Services

Services read `.env` (see the `secrets-config` skill). Then:

```bash
npm ci                            # once, from the root (npm workspaces)
npm run start:dev                 # all core services
npm start -w dev_proxy            # browse http://localhost:3010
```

`eddn_listener` connects to the **live EDDN firehose** and writes real data. For isolated work, start only the services you need.

## Smoke test

After bringing things up, check:

- `curl -s localhost:3011/health` returns `{"database":"up",...}`
- `curl -s localhost:3011/api/ebgs/v6/ticks | head` returns JSON
- `curl -sI localhost:3010/` returns 200 from the frontend
- the services' logs show `Connected to postgres://...` and no "needs migrating" errors

Report what is running, its ports, and anything that failed, with the log lines.

## Notes

- systemd `--user` is degraded under WSL. Don't rely on systemd units locally unless the user has enabled systemd in `/etc/wsl.conf`. Production uses systemd (see `deploy-vps`).
- Stop only containers and processes you started.
