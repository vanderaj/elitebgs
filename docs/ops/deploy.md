# Deploying Elite BGS

How to set up a production host and ship releases to it. This is the guide for a new installation (to start from a seeded development database, follow the steps in order in [first-deploy.md](first-deploy.md)); a site that still runs on MongoDB moves across with [migrate-from-mongodb.md](migrate-from-mongodb.md). The target is Debian 13 (trixie) on a VPS. Every service runs under systemd as the `elitebgs` user, and nginx terminates TLS, serves the built website and proxies the backend. There is no Node server for the website: it is static files.

The site can have a domain of its own (`https://elitebgs.example/`), or share a domain that already has a site, under a path (`https://example.org/elitebgs/`). The steps below cover both; [Sharing a domain](#sharing-a-domain) has what differs. The host can also share its PostgreSQL server with other applications: see [Sharing a PostgreSQL server](#sharing-a-postgresql-server).

```
internet ──443──> nginx ─┬─ /, /assets/...          -> /opt/elitebgs/current/frontend/dist
                         ├─ /mcp                    -> mcp 127.0.0.1:4016 (reads the backend's API)
                         └─ /api, /auth, /frontend  -> backend 127.0.0.1:4011
                                                       eddn-listener 127.0.0.1:4013
                                                       tick-listener 127.0.0.1:4014
                                                       guild-bot 127.0.0.1:4015 (optional)
                                                       PostgreSQL (and the optional Redis) on localhost
```

The files are in `deploy/`:

| Path | What it is |
| --- | --- |
| `systemd/elitebgs-*.service`, `elitebgs.target` | One unit per service, hardened (`systemd-analyze security` rates them 1.2, "OK") |
| `nginx/elitebgs-locations.conf`, `nginx/snippets/` | The site inside a server block: static files, the proxy, rate limits, security headers and the Content Security Policy |
| `nginx/elitebgs-http-context.conf` | Rate limit zones and the backend and MCP upstreams (installed in `conf.d/`) |
| `nginx/elitebgs-http.conf`, `nginx/elitebgs-https.conf` | Server blocks for a domain of its own: port 80 (Let's Encrypt challenges, redirect) and 443 (TLS) |
| `modsecurity/elitebgs-before-crs.conf` | ModSecurity rules to load before the OWASP Core Rule Set, if the host runs it |
| `scripts/install.sh` | First-time host setup, safe to run again |
| `scripts/build-release.sh` | Builds a release tarball from a commit |
| `scripts/deploy.sh`, `rollback.sh`, `healthcheck.sh` | Run on the host (installed to `/opt/elitebgs/bin`) |
| `check.sh` | Checks all of the above without a host (CI runs it) |

## 1. Prepare the host

Start from a fresh Debian 13 install with SSH key login. The versions are in [versions.md](versions.md).

1. **Node 26**, at `/usr/bin/node`, from NodeSource (`deb.nodesource.com`, `node_26.x`) or the official tarball. Debian's own package is too old.
2. **PostgreSQL**: Debian 13's own package (PostgreSQL 17) is enough; for 19, add the PostgreSQL project's apt repo (`apt.postgresql.org`, suite `trixie-pgdg`) first. Then create a role and a database for Elite BGS, both named after the `elitebgs` user the services run as:

   ```sh
   apt install postgresql
   sudo -u postgres createuser elitebgs
   sudo -u postgres createdb --owner elitebgs elite_bgs
   ```

   The services then connect over the Unix socket with peer authentication, which Debian's `pg_hba.conf` allows by default (`local all all peer`): PostgreSQL checks the connecting process's user, so there is no password to keep. Leave PostgreSQL listening on localhost only (Debian's default). The tables are created at the first deploy (step 4), which applies the schema migrations.
3. **Redis 8**, only if you want the optional response cache (the API answers without it; leave it out unless load calls for it): from Redis's apt repo or Debian's package if it is 8.x, bound to 127.0.0.1 with a password (`requirepass`), then `REDIS_ENABLED=true` and `REDIS_URL` for the backend. Cached responses are served for `REDIS_CACHE_TTL` seconds (default 300), so new data can take that long to show on the site and in the API.
4. Then, from a checkout of this repository or an unpacked release, as root:

   ```sh
   deploy/scripts/install.sh --domain elitebgs.example --email admin@elitebgs.example --harden --firewall
   ```

   With `--harden` and `--firewall` on a fresh host. For a host that already runs other sites, see [Sharing a domain](#sharing-a-domain).

   It installs nginx and certbot; creates the `elitebgs` user and the directories below; installs the units, the nginx configuration and the host scripts; and gets a Let's Encrypt certificate. The DNS name must already point at the host. `--harden` adds fail2ban for SSH and unattended upgrades. `--firewall` lets in only SSH (`--ssh-port`, default 22), 80 and 443: check the SSH port before using it. It never edits a file it didn't install, and never starts a service.

| Path | Owner, mode | Holds |
| --- | --- | --- |
| `/opt/elitebgs/releases/<release>` | root, read-only to the services | Unpacked releases |
| `/opt/elitebgs/current` | root | Symlink to the live release |
| `/opt/elitebgs/bin` | root | `deploy.sh`, `rollback.sh`, `healthcheck.sh` |
| `/etc/elitebgs/<service>.env` | root, 0644, optional | Non-secret settings |
| `/etc/elitebgs/credentials/<service>.env` | root, 0600, required | Secrets, read by systemd and given to the service as a credential |

## 2. Configure the services

Each service reads its settings from the environment, as listed in [`.env.example`](../../.env.example). On the host they come from two places:

- **Secrets** go in `/etc/elitebgs/credentials/<service>.env` (`backend`, `eddn-listener`, `tick-listener`, `guild-bot`, `mcp`; the MCP server's may stay empty), in `KEY=value` form. systemd hands the file to the service as `$CREDENTIALS_DIRECTORY/secrets.env`, so secrets never appear in the process environment or `systemctl show`. Put `SESSION_SECRET`, the Redis URL with its password (if you use the cache), the Discord client secret, `GUILD_BOT_SECRET`, the bot token and Bugsnag keys here.
- **Everything else** can go in `/etc/elitebgs/<service>.env`. Each of the backend, listeners and bot needs the database:

  ```sh
  POSTGRES_URL=postgresql:///elite_bgs?host=/run/postgresql
  ```

  With the Unix socket and peer authentication (above) there is no `POSTGRES_USER` or `POSTGRES_PASSWORD`. A database on another host, or one that uses passwords, takes `POSTGRES_URL=postgres://host:5432/elite_bgs` (add `?sslmode=verify-full` over a network) with `POSTGRES_USER` and `POSTGRES_PASSWORD`; the password then goes in the credentials file.
 The units already set `NODE_ENV=production`, `HOST=127.0.0.1`, the production `PORT` and `ELITEBGS_SKIP_DOTENV=true` (no `.env` files are read).

The backend needs `PUBLIC_URL=https://elitebgs.example` (with the path when sharing a domain: `https://example.org/elitebgs`), and the Discord application's redirect URL must match it: see [discord-auth.md](discord-auth.md), which also covers making the first administrator. Leave `TRUST_PROXY` at its default, `loopback`, because nginx is on the same host.

The MCP server (`elitebgs-mcp`) has no database: its tools read the backend's public API on localhost (its unit sets `MCP_API_URL=http://127.0.0.1:4011`), passing each client's address on so the API's per-IP limit applies to every MCP client separately. Put the same `PUBLIC_URL` in `/etc/elitebgs/mcp.env`: requests may name only its host (or localhost) in `Host` and `Origin`. `MCP_RATE_LIMIT` (requests per client IP per minute, default 120) and `MCP_CONCURRENCY` (requests handled at once, default 32; more get 503) can go there too.

A service that is missing a setting fails at startup and names the missing keys (never their values) in `journalctl -u elitebgs-<service>`.

Enable the services you run. The guild bot is optional:

```sh
systemctl enable elitebgs-backend elitebgs-eddn-listener elitebgs-tick-listener
systemctl enable elitebgs-mcp          # the MCP server for AI assistants, at /mcp
systemctl enable elitebgs-guild-bot    # only with a Discord server for admin notices
```

## 3. Build a release

On a machine with the same OS and CPU architecture as the host (Debian 13, x86-64) and Node 26, from a clean checkout of the commit to ship:

```sh
VUE_APP_BUGSNAG_ENABLED=false deploy/scripts/build-release.sh /tmp
# -> /tmp/elitebgs-9.0.0-<commit>.tar.gz
```

When the site is served under a path, add `VUE_APP_BASE_PATH=/elitebgs/` (the same path, with slashes at both ends). It builds from the committed tree at `HEAD`. Each service gets its production `node_modules` (zeromq and @resvg/resvg-js include native binaries, hence the same platform), and the frontend is built with the `VUE_APP_*` variables from the environment. Those are compiled into the public bundle, so they must never hold a secret. The tarball contains `backend`, the listeners, `guild_bot`, `packages/db` (the database code and its migrations), `shared`, `openapi/dist`, `frontend/dist`, `deploy`, `tools/mongo-to-postgres` (for moving a site from MongoDB) and a `RELEASE` file naming the commit.

## 4. Deploy

Copy the tarball to the host, then as root:

```sh
/opt/elitebgs/bin/deploy.sh --url https://elitebgs.example/ /tmp/elitebgs-9.0.0-<commit>.tar.gz
```

`deploy.sh`:

1. unpacks the release into `/opt/elitebgs/releases/`, owned by root;
2. applies the new release's pending schema migrations (`node packages/db/src/cli.ts migrate`, as the `elitebgs` user with the backend's settings);
3. points `/opt/elitebgs/current` at the release (an atomic rename) and restarts the enabled services;
4. waits up to 90 seconds for every enabled service's `/health` and, with `--url`, the site's front page;
5. if a check fails, switches back to the previous release and restarts it;
6. keeps the five newest releases (`--keep N`; `--keep 3` on a small disk), always including the current and previous ones.

nginx needs no reload: it serves from `current`, so the new website goes live at the switch.

**Migrations** are the SQL files in `packages/db/migrations`. The database records which have run (table `schema_migrations`), so each runs once, in order, each in its own transaction. A failed migration stops the deploy with the old release still live and the database as it was. The services refuse to start on a database with migrations pending, naming them. Back up before a release whose notes say a migration rewrites data ([Backups](#backups)). To see what a release would apply, run `node packages/db/src/cli.ts status` from it with the same settings.

## Rolling back

```sh
/opt/elitebgs/bin/rollback.sh --list
/opt/elitebgs/bin/rollback.sh                       # the release before the current one
/opt/elitebgs/bin/rollback.sh elitebgs-9.0.0-<commit>
```

This doesn't undo schema migrations. Migrations add to the schema in a way the previous release still works with; a release whose notes say otherwise can only be rolled back by restoring the backup taken before it.

## Seeding the database

A new database is empty until players visit systems. Seed it from a Spansh dump as in [seeding.md](seeding.md), but on a development machine, not the VPS. The import needs the 4.8 GB dump and a lot of CPU; the result is small. Then move it across:

```sh
# on the development machine (the compose PostgreSQL, or any with the seeded database);
# leave out the test suites' schemas and the development logins
pg_dump -Fc --no-owner --no-privileges --exclude-schema='test_*' --exclude-table-data=public.sessions \
  -h 127.0.0.1 -U elitebgs elite_bgs > elite_bgs.dump

# copy elite_bgs.dump to the host, then there, before the first deploy (or with the
# services stopped), into the new, empty database:
sudo -u elitebgs pg_restore --no-owner --no-privileges --exit-on-error -d elite_bgs elite_bgs.dump
```

The dump carries the schema, its migration records and the `configs` row. Check the row afterwards (`sudo -u elitebgs psql elite_bgs -c 'TABLE configs'`), since the development settings come with it. Then deploy as usual: `deploy.sh` applies any migrations the release has that the dump doesn't. [first-deploy.md](first-deploy.md) puts the whole move, from the dump to a running site, in order.

## Disk space

A database seeded from Spansh's December 2026 dump takes about 1.9 GB in PostgreSQL, indexes included (stations and station history are half of it). PostgreSQL doesn't compress ordinary rows, so it needs about twice the space MongoDB did for the same data. EDDN then adds history every day: MongoDB grew by about 30 MB a day, so plan for roughly 60 MB a day in PostgreSQL (an estimate from that ratio, not yet measured over weeks), or about 20 GB a year. Add a few hundred MB for the releases kept in `/opt/elitebgs/releases`, the journal (capped by journald's `SystemMaxUse`) and the nightly dumps below, which are compressed and much smaller than the database.

A full disk stops PostgreSQL, and with it the listener. Have the VPS provider's monitoring, or a check of your own, warn at 80%. For example, a root crontab line that writes to the journal:

```sh
*/30 * * * * [ "$(df --output=pcent / | tail -1 | tr -dc 0-9)" -lt 80 ] || logger -p user.warning -t elitebgs "disk over 80 percent full"
```

## Backups

`pg_dump` takes a consistent copy while the services run. A nightly dump, keeping a week, as a root crontab line:

```sh
15 3 * * * install -d -o elitebgs -m 0700 /var/backups/elitebgs && sudo -u elitebgs sh -c 'pg_dump -Fc elite_bgs > /var/backups/elitebgs/elite_bgs-$(date +\%a).dump'
```

(The day name in the file name keeps seven, each overwritten a week later.) Copy them off the host too. A dump restores into an empty database owned by `elitebgs` with `pg_restore --no-owner --no-privileges -d elite_bgs <file>`. The sessions and the users table are in it: treat the files as private.

## Sharing a domain

To serve Elite BGS under a path of a site that already has an nginx server block and a certificate (for example `https://example.org/elitebgs/` next to an existing site at `https://example.org/`):

1. Install with the path and `--existing-server`. Leave out `--harden` and `--firewall` if the host already has its own:

   ```sh
   deploy/scripts/install.sh --domain example.org --path /elitebgs --existing-server
   ```

   This installs the snippets, `/etc/nginx/snippets/elitebgs-locations.conf` (filled in for `/elitebgs`) and `/etc/nginx/conf.d/elitebgs.conf`, and changes nothing else in nginx.
2. Add one line to the existing server block for port 443, then check and reload:

   ```nginx
   include snippets/elitebgs-locations.conf;
   ```

   ```sh
   nginx -t && systemctl reload nginx
   ```

3. Build releases with `VUE_APP_BASE_PATH=/elitebgs/`, and set the backend's `PUBLIC_URL=https://example.org/elitebgs`. The Discord redirect URL is then `https://example.org/elitebgs/auth/discord/callback`.

What the snippet does inside someone else's server block:

- Every location is a `^~` prefix location under `/elitebgs/`, so the server's own regex locations (PHP and the like) never see Elite BGS requests, and Elite BGS never sees theirs. `/elitebgs` redirects to `/elitebgs/`.
- Each location sets all of its own headers and compression. nginx drops the server's `add_header` lines in a location that has its own, so the other site's headers neither apply to Elite BGS nor get changed by it.
- The backend still sees `/api`, `/auth` and `/frontend`: nginx strips the prefix on the way in, and adds it back to the backend's redirects (`proxy_redirect`) and to the session cookie's path (`proxy_cookie_path`), which keeps that cookie away from the rest of the domain. Under a path the cookie is named `__Secure-EliteBGS` rather than `__Host-EliteBGS`, since `__Host-` cookies must have `Path=/`.
- TLS, HTTP/2 and the access and error logs are the server's. The logs land wherever that server writes them, so the host's existing logrotate rule for nginx covers them: Elite BGS needs no logrotate entry. The services log to journald (see [Day to day](#day-to-day)).
- The rate limit zones (`elitebgs_pages`, `elitebgs_backend`) and the upstream (`elitebgs_backend`) are in `conf.d/elitebgs.conf` and named so they can't clash. The 429 status for rate-limited requests is set only in Elite BGS locations.

### With ModSecurity and the OWASP Core Rule Set

If the server has `modsecurity on`, it applies to Elite BGS too. `install.sh` writes `/etc/nginx/elitebgs-before-crs.conf` (filled in for the path) when it finds ModSecurity's configuration. Include that file in the ModSecurity configuration *above* the Core Rule Set, next to any other exclusion files loaded before it:

```
Include /etc/nginx/elitebgs-before-crs.conf
Include /etc/modsecurity/crs/crs-setup.conf
Include /usr/share/modsecurity-crs/rules/*.conf
```

Its rules apply only under the Elite BGS path:

- The account and admin routes use `PUT` and `DELETE`, which the Core Rule Set refuses by default (rule 911100). The rule allows them for those routes only. Without it, monitoring a faction and the admin page fail with 403.
- A commented-out rule switches Elite BGS paths to detection only. Use it for the first days after going live, read the audit log for false positives, and add exclusions for what you find. Faction and system names in query strings are the likeliest cause. Then remove it.

Rule ids are 1001000–1001099. The API is read-only, its query strings are validated against the OpenAPI spec, and every database query passes its values as parameters, never as SQL text, so exclusions for the API's query parameters are safe when the Core Rule Set flags a name.

## Sharing a PostgreSQL server

Elite BGS can use a PostgreSQL server that other applications use too. It needs only a role and a database (or a schema) of its own: no superuser rights, no extensions, and nothing outside its database.

- **A database of its own** (the usual case): create the `elitebgs` role and the `elite_bgs` database owned by it, as in [step 1](#1-prepare-the-host). With the Unix socket and peer authentication no other application's credentials are involved. If the server's `pg_hba.conf` doesn't allow peer authentication for local connections, add a line for Elite BGS above the more general ones, then `systemctl reload postgresql`:

  ```
  # TYPE  DATABASE   USER      METHOD
  local   elite_bgs  elitebgs  peer
  ```

- **A schema in a shared database**, where you are given one database for several things: create a schema owned by the role (`CREATE SCHEMA elitebgs AUTHORIZATION elitebgs;` in that database), and set `POSTGRES_SCHEMA=elitebgs` beside `POSTGRES_URL` for every service. The migrations, the tables and the record of applied migrations all go in that schema.
- **Another host**, such as a managed PostgreSQL: use `POSTGRES_URL=postgres://<host>:5432/<database>?sslmode=verify-full` with `POSTGRES_USER` and `POSTGRES_PASSWORD` (the password in the credentials file). The role must own the database or schema, because the migrations create tables.
- **Connections**: each service keeps a pool of up to 10 (four services, so up to 40, though they use far fewer). PostgreSQL allows 100 by default for the whole server. On a busy shared server, set `POSTGRES_MAX_CONNECTIONS=5` per service, or limit the role: `ALTER ROLE elitebgs CONNECTION LIMIT 30;`.
- **Memory and disk**: the database is small next to most (see [Disk space](#disk-space)); the server's existing settings are fine. Back it up with the server's other databases, or as in [Backups](#backups).

## Day to day

- Status and logs: `systemctl status 'elitebgs-*'`, `journalctl -u elitebgs-backend -f`. Logs go only to journald, one JSON object per line (`level`, `time`, `service`, `msg`, plus context such as `err` with its stack, or `req`/`res`/`responseTime` for a request). To read them: `journalctl -u elitebgs-backend -o cat | jq -c 'select(.level == "error" or .level == "fatal")'`, or pipe through `npx pino-pretty`. `LOG_LEVEL` (default `info`) sets how much is written; `GET /health` is not logged. Secrets, cookies, sessions and the EDDN uploader id are redacted. To keep about four weeks, set `MaxRetentionSec=4week` in `/etc/systemd/journald.conf`.
- Health: `/opt/elitebgs/bin/healthcheck.sh`. Each service answers `GET /health` on localhost only: the backend checks PostgreSQL and reports Redis, the eddn-listener reports its last EDDN message, PostgreSQL and its work queue (`queue.dropped` above 0 means messages arrived faster than they could be stored: raise `EDDN_QUEUE_LIMIT`, or `EDDN_CONCURRENCY` with `POSTGRES_MAX_CONNECTIONS`; `queue.maxWaiting` and `queue.maxWaitingAt` give the deepest backlog since start-up and when, so a peak close to `EDDN_QUEUE_LIMIT` warns before anything is dropped), the tick-listener its last tick, the bot whether it is logged in, and the MCP server whether the API answers it and how many requests it has handled and refused. nginx doesn't pass `/health` on, so it isn't public. Administrators see all of them on the website's Admin page, Health tab (refreshed every 30 seconds): the backend asks each service's `/health` on localhost, at `EDDN_LISTENER_URL`, `TICK_LISTENER_URL` and `MCP_URL` (the backend's unit sets them to ports 4013, 4014 and 4016; set them in `/etc/elitebgs/backend.env` if you change those ports) and `GUILD_BOT_URL`, with a 2-second timeout.
- Restart everything: `systemctl restart elitebgs.target`.
- Certificates renew through certbot's timer, which reloads nginx.
- Hardening check: `systemd-analyze security elitebgs-backend`.

## What nginx does

- Serves `frontend/dist` (under the path, when sharing a domain). Unknown paths get `index.html` (the website does its own routing), limited to 120 page loads a minute per client IP (burst 60), as the old frontend server did. `/assets/` files carry content hashes and are cached for a year. `index.html` is never cached.
- Proxies `/api`, `/auth` and `/frontend` to the backend, and `/mcp` to the MCP server, over keep-alive connections, replacing `X-Forwarded-For` with the client's address and passing the `Host` on. A coarse limit of 20 requests a second per IP (burst 100) sits in front of the services' own limits (`API_RATE_LIMIT`, `ACCOUNT_RATE_LIMIT`, `MCP_RATE_LIMIT`).
- Adds HSTS, `nosniff`, `X-Frame-Options: DENY`, a referrer policy, a permissions policy and `Cross-Origin-Opener-Policy` to every response, and hides `X-Powered-By`. The website gets a Content Security Policy that allows scripts only from the site itself. Styles may be inline because Vuetify and ECharts need it. Connections are allowed to the site itself and Bugsnag. Proxied responses get no CSP from nginx: the backend sets its own where it serves anything a browser renders (chart SVGs).
- On a domain of its own: TLS 1.2 and 1.3 only and HTTP/2. If the host has TLS settings of its own (certbot's `options-ssl-nginx.conf`, a choice of key exchange groups), use those in `elitebgs-https.conf` instead. When sharing a domain, TLS is the server's.
- A 64 KB request body limit on the backend's and the MCP server's routes.

Run `deploy/check.sh` after changing anything in `deploy/`. It runs `nginx -t` on both layouts: a domain of its own, and under `/elitebgs` in another site's server block. It needs shellcheck, systemd-analyze, openssl and Docker or Podman.

## Not yet done

- A GitHub Actions workflow that builds the tarball and deploys it, with a `production` environment and a restricted deploy key. It waits until a host is chosen.
- Secrets from SOPS (age) instead of hand-written credential files.
- Graceful shutdown: on stop the services exit straight away. systemd waits up to 30 seconds. The listener's transactions are atomic, so a message being processed at that moment is lost, not half-written.
