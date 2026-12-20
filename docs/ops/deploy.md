# Deploying Elite BGS

How to set up a production host and ship releases to it. The target is Debian 13 (trixie) on a VPS. Every service runs under systemd as the `elitebgs` user, and nginx terminates TLS, serves the built website and proxies the backend. There is no Node server for the website: it is static files.

The site can have a domain of its own (`https://elitebgs.example/`), or share a domain that already has a site, under a path (`https://example.org/elitebgs/`). The steps below cover both; [Sharing a domain](#sharing-a-domain) has what differs.

```
internet ──443──> nginx ─┬─ /, /assets/...          -> /opt/elitebgs/current/frontend/dist
                         └─ /api, /auth, /frontend  -> backend 127.0.0.1:4011
                                                       eddn-listener 127.0.0.1:4013
                                                       tick-listener 127.0.0.1:4014
                                                       guild-bot 127.0.0.1:4015 (optional)
                                                       MongoDB, Redis on localhost
```

The files are in `deploy/`:

| Path | What it is |
| --- | --- |
| `systemd/elitebgs-*.service`, `elitebgs.target` | One unit per service, hardened (`systemd-analyze security` rates them 1.2, "OK") |
| `nginx/elitebgs-locations.conf`, `nginx/snippets/` | The site inside a server block: static files, the proxy, rate limits, security headers and the Content Security Policy |
| `nginx/elitebgs-http-context.conf` | Rate limit zones and the backend upstream (installed in `conf.d/`) |
| `nginx/elitebgs-http.conf`, `nginx/elitebgs-https.conf` | Server blocks for a domain of its own: port 80 (Let's Encrypt challenges, redirect) and 443 (TLS) |
| `modsecurity/elitebgs-before-crs.conf` | ModSecurity rules to load before the OWASP Core Rule Set, if the host runs it |
| `scripts/install.sh` | First-time host setup, safe to run again |
| `scripts/build-release.sh` | Builds a release tarball from a commit |
| `scripts/deploy.sh`, `rollback.sh`, `healthcheck.sh` | Run on the host (installed to `/opt/elitebgs/bin`) |
| `check.sh` | Checks all of the above without a host (CI runs it) |

## 1. Prepare the host

Start from a fresh Debian 13 install with SSH key login. The versions are in [versions.md](versions.md).

1. **Node 26**, at `/usr/bin/node`, from NodeSource (`deb.nodesource.com`, `node_26.x`) or the official tarball. Debian's own package is too old.
2. **MongoDB 9.0** from MongoDB's apt repo (`repo.mongodb.org/apt/debian trixie/mongodb-org/9.0`). The listener writes in transactions, so run it as a replica set even on one host:
   - in `/etc/mongod.conf` set `net.bindIp: 127.0.0.1`, `replication.replSetName: rs0`, `security.authorization: enabled` and `security.keyFile` (a file of random base64, `mongodb:mongodb 0400`);
   - also set these two before the first start, because each applies only to what is created after it (see [Disk space](#disk-space)):

     ```yaml
     storage:
       wiredTiger:
         collectionConfig:
           blockCompressor: zstd   # history compresses to about half of the default (snappy)
     replication:
       replSetName: rs0
       oplogSizeMB: 2048          # otherwise 5% of the disk, up to 50 GB
     ```

   - `rs.initiate()` once, then create an admin user and the application user with `readWrite` on `elite_bgs`;
   - create the `configs` document. `dev/mongo-init/` does both for development and shows what's needed.
3. **Redis 8** (optional cache), from Redis's apt repo or Debian's package if it is 8.x, bound to 127.0.0.1 with a password (`requirepass`).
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

- **Secrets** go in `/etc/elitebgs/credentials/<service>.env` (`backend`, `eddn-listener`, `tick-listener`, `guild-bot`), in `KEY=value` form. systemd hands the file to the service as `$CREDENTIALS_DIRECTORY/secrets.env`, so secrets never appear in the process environment or `systemctl show`. Put the MongoDB and Redis URLs and passwords, `SESSION_SECRET`, the Discord client secret, `GUILD_BOT_SECRET`, the bot token and Bugsnag keys here.
- **Everything else** can go in `/etc/elitebgs/<service>.env`. The units already set `NODE_ENV=production`, `HOST=127.0.0.1`, the production `PORT` and `ELITEBGS_SKIP_DOTENV=true` (no `.env` files are read).

The backend needs `PUBLIC_URL=https://elitebgs.example` (with the path when sharing a domain: `https://example.org/elitebgs`), and the Discord application's redirect URL must match it: see [discord-auth.md](discord-auth.md), which also covers making the first administrator. Leave `TRUST_PROXY` at its default, `loopback`, because nginx is on the same host.

A service that is missing a setting fails at startup and names the missing keys (never their values) in `journalctl -u elitebgs-<service>`.

Enable the services you run. The guild bot is optional:

```sh
systemctl enable elitebgs-backend elitebgs-eddn-listener elitebgs-tick-listener
systemctl enable elitebgs-guild-bot    # only with a Discord server for admin notices
```

## 3. Build a release

On a machine with the same OS and CPU architecture as the host (Debian 13, x86-64) and Node 26, from a clean checkout of the commit to ship:

```sh
VUE_APP_BUGSNAG_ENABLED=false deploy/scripts/build-release.sh /tmp
# -> /tmp/elitebgs-9.0.0-<commit>.tar.gz
```

When the site is served under a path, add `VUE_APP_BASE_PATH=/elitebgs/` (the same path, with slashes at both ends). It builds from the committed tree at `HEAD`. Each service gets its production `node_modules` (zeromq and @resvg/resvg-js include native binaries, hence the same platform), and the frontend is built with the `VUE_APP_*` variables from the environment. Those are compiled into the public bundle, so they must never hold a secret. The tarball contains `backend`, the listeners, `guild_bot`, `shared`, `openapi/dist`, `frontend/dist`, `deploy` and a `RELEASE` file naming the commit.

## 4. Deploy

Copy the tarball to the host, then as root:

```sh
/opt/elitebgs/bin/deploy.sh --url https://elitebgs.example/ /tmp/elitebgs-9.0.0-<commit>.tar.gz
```

`deploy.sh`:

1. unpacks the release into `/opt/elitebgs/releases/`, owned by root;
2. runs any migrations named with `--migrate`;
3. points `/opt/elitebgs/current` at the release (an atomic rename) and restarts the enabled services;
4. waits up to 90 seconds for every enabled service's `/health` and, with `--url`, the site's front page;
5. if a check fails, switches back to the previous release and restarts it;
6. keeps the five newest releases (`--keep N`; `--keep 3` on a small disk), always including the current and previous ones.

nginx needs no reload: it serves from `current`, so the new website goes live at the switch.

**Migrations** are not tracked or run automatically. When a release's notes ask for one, name it: `--migrate 20261221-faction-history-left`. It runs from the new release as the `elitebgs` user with the backend's credentials, before the switch. A failed migration stops the deploy with the old release still live. Read the migration's notes first (for example, run it with `--dry-run` by hand), and back up with `mongodump` before any that changes data.

## Rolling back

```sh
/opt/elitebgs/bin/rollback.sh --list
/opt/elitebgs/bin/rollback.sh                       # the release before the current one
/opt/elitebgs/bin/rollback.sh elitebgs-9.0.0-<commit>
```

This doesn't undo data migrations. Check whether the older code can read the migrated data before rolling back past one.

## Seeding the database

A new database is empty until players visit systems. Seed it from a Spansh dump as in [seeding.md](seeding.md), but on a development machine, not the VPS. The import needs the 4.8 GB dump and a lot of CPU; the result is small. Then move it across:

```sh
# on the development machine (the compose MongoDB, or any with the seeded database)
mongodump --uri "$MONGO_URL" --db elite_bgs --gzip --archive=elite_bgs.gz   # about 280 MB, under a minute

# copy elite_bgs.gz to the host, then there (the services stopped, or not yet started):
mongorestore --uri "mongodb://<admin user>@127.0.0.1:27017/?authSource=admin" \
  --gzip --archive=elite_bgs.gz --nsInclude 'elite_bgs.*' --drop
```

The restore writes every collection afresh, so it is compact and takes the host's `zstd` setting. Keep the host's `configs` document if it differs from the development one: restore with `--nsExclude 'elite_bgs.configs'`.

## Disk space

Measured in December 2026 on a database seeded from Spansh, with EDDN running:

| | On disk |
| --- | --- |
| Whole database, freshly restored (data and indexes) | about 0.9 GB (snappy), 0.6 GB (zstd) |
| Growth from EDDN | about 30 MB a day, under 1 GB a month (mostly faction history: about 90,000 entries a day, one per faction for each system visited since the last tick) |
| Oplog | as set by `oplogSizeMB` (2 GB above) |
| Releases | a few hundred MB each, times `--keep` |
| journald logs, four weeks | usually under 1 GB |

With the OS and packages (3–4 GB), a 20 GB disk has room for years of history. Data that has been rewritten in place (for example by a migration) can take far more space than a fresh copy: `compact` (see [seeding.md](seeding.md#existing-databases)) or a dump and restore gives it back.

A full disk stops MongoDB, and with it the listener. Have the VPS provider's monitoring, or a check of your own, warn at 80%. For example, a root crontab line that writes to the journal:

```sh
*/30 * * * * [ "$(df --output=pcent / | tail -1 | tr -dc 0-9)" -lt 80 ] || logger -p user.warning -t elitebgs "disk over 80 percent full"
```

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
- The backend still sees `/api`, `/auth` and `/frontend`: nginx strips the prefix on the way in, and adds it back to the backend's redirects (`proxy_redirect`) and to the session cookie's path (`proxy_cookie_path`), which keeps that cookie away from the rest of the domain.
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

Rule ids are 1001000–1001099. The API is read-only, its query strings are validated against the OpenAPI spec, and nothing reaches a SQL database, so exclusions for the API's query parameters are safe when the Core Rule Set flags a name.

## Day to day

- Status and logs: `systemctl status 'elitebgs-*'`, `journalctl -u elitebgs-backend -f`. Logs go only to journald. To keep about four weeks, set `MaxRetentionSec=4week` in `/etc/systemd/journald.conf`.
- Health: `/opt/elitebgs/bin/healthcheck.sh`. Each service answers `GET /health` on localhost only: the backend checks MongoDB and reports Redis, the listeners report their last EDDN message or tick, and the bot whether it is logged in. nginx doesn't pass `/health` on, so it isn't public.
- Restart everything: `systemctl restart elitebgs.target`.
- Certificates renew through certbot's timer, which reloads nginx.
- Hardening check: `systemd-analyze security elitebgs-backend`.

## What nginx does

- Serves `frontend/dist` (under the path, when sharing a domain). Unknown paths get `index.html` (the website does its own routing), limited to 120 page loads a minute per client IP (burst 60), as the old frontend server did. `/assets/` files carry content hashes and are cached for a year. `index.html` is never cached.
- Proxies `/api`, `/auth` and `/frontend` to the backend over a keep-alive connection, replacing `X-Forwarded-For` with the client's address. A coarse limit of 20 requests a second per IP (burst 100) sits in front of the backend's own limits (`API_RATE_LIMIT`, `ACCOUNT_RATE_LIMIT`).
- Adds HSTS, `nosniff`, `X-Frame-Options: DENY`, a referrer policy, a permissions policy and `Cross-Origin-Opener-Policy` to every response, and hides `X-Powered-By`. The website gets a Content Security Policy that allows scripts only from the site itself. Styles may be inline because Vuetify and ECharts need it. Connections are allowed to the site itself and Bugsnag. Proxied responses get no CSP from nginx: the backend sets its own where it serves anything a browser renders (chart SVGs).
- On a domain of its own: TLS 1.2 and 1.3 only and HTTP/2. If the host has TLS settings of its own (certbot's `options-ssl-nginx.conf`, a choice of key exchange groups), use those in `elitebgs-https.conf` instead. When sharing a domain, TLS is the server's.
- A 64 KB request body limit on the backend's routes.

Run `deploy/check.sh` after changing anything in `deploy/`. It runs `nginx -t` on both layouts: a domain of its own, and under `/elitebgs` in another site's server block. It needs shellcheck, systemd-analyze, openssl and Docker or Podman.

## Not yet done

- A GitHub Actions workflow that builds the tarball and deploys it, with a `production` environment and a restricted deploy key. It waits until a host is chosen.
- Secrets from SOPS (age) instead of hand-written credential files.
- Graceful shutdown: on stop the services exit straight away. systemd waits up to 30 seconds. The listener's transactions are atomic, so a message being processed at that moment is lost, not half-written.
