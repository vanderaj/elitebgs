# Deploying Elite BGS

How to set up a production host and ship releases to it. The target is Debian 13 (trixie) on a VPS. Every service runs under systemd as the `elitebgs` user, and nginx terminates TLS, serves the built website and proxies the backend. There is no Node server for the website: it is static files.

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
| `nginx/elitebgs-http.conf` | Port 80: Let's Encrypt challenges and the redirect to HTTPS |
| `nginx/elitebgs-https.conf`, `nginx/snippets/` | The site: TLS, static files, the proxy, rate limits, security headers and the Content Security Policy |
| `scripts/install.sh` | First-time host setup, safe to run again |
| `scripts/build-release.sh` | Builds a release tarball from a commit |
| `scripts/deploy.sh`, `rollback.sh`, `healthcheck.sh` | Run on the host (installed to `/opt/elitebgs/bin`) |
| `check.sh` | Checks all of the above without a host (CI runs it) |

## 1. Prepare the host

Start from a fresh Debian 13 install with SSH key login. The versions are in [versions.md](versions.md).

1. **Node 26**, at `/usr/bin/node`, from NodeSource (`deb.nodesource.com`, `node_26.x`) or the official tarball. Debian's own package is too old.
2. **MongoDB 9.0** from MongoDB's apt repo (`repo.mongodb.org/apt/debian trixie/mongodb-org/9.0`). The listener writes in transactions, so run it as a replica set even on one host:
   - in `/etc/mongod.conf` set `net.bindIp: 127.0.0.1`, `replication.replSetName: rs0`, `security.authorization: enabled` and `security.keyFile` (a file of random base64, `mongodb:mongodb 0400`);
   - `rs.initiate()` once, then create an admin user and the application user with `readWrite` on `elite_bgs`;
   - create the `configs` document. `dev/mongo-init/` does both for development and shows what's needed.
3. **Redis 8** (optional cache), from Redis's apt repo or Debian's package if it is 8.x, bound to 127.0.0.1 with a password (`requirepass`).
4. Then, from a checkout of this repository or an unpacked release, as root:

   ```sh
   deploy/scripts/install.sh --domain elitebgs.example --email admin@elitebgs.example --firewall
   ```

   It installs nginx, certbot, ufw, fail2ban and unattended-upgrades; creates the `elitebgs` user and the directories below; installs the units, the nginx site and the host scripts; and gets a Let's Encrypt certificate. The DNS name must already point at the host. `--firewall` lets in only SSH (`--ssh-port`, default 22), 80 and 443: check the SSH port before using it. It never starts a service.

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

The backend needs `PUBLIC_URL=https://elitebgs.example`, and the Discord application's redirect URL must match it: see [discord-auth.md](discord-auth.md), which also covers making the first administrator. Leave `TRUST_PROXY` at its default, `loopback`, because nginx is on the same host.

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

It builds from the committed tree at `HEAD`. Each service gets its production `node_modules` (zeromq and @resvg/resvg-js include native binaries, hence the same platform), and the frontend is built with the `VUE_APP_*` variables from the environment. Those are compiled into the public bundle, so they must never hold a secret. The tarball contains `backend`, the listeners, `guild_bot`, `shared`, `openapi/dist`, `frontend/dist`, `deploy` and a `RELEASE` file naming the commit.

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
6. keeps the five newest releases (`--keep N`), always including the current and previous ones.

nginx needs no reload: it serves from `current`, so the new website goes live at the switch.

**Migrations** are not tracked or run automatically. When a release's notes ask for one, name it: `--migrate 20261221-faction-history-left`. It runs from the new release as the `elitebgs` user with the backend's credentials, before the switch. A failed migration stops the deploy with the old release still live. Read the migration's notes first (for example, run it with `--dry-run` by hand), and back up with `mongodump` before any that changes data.

## Rolling back

```sh
/opt/elitebgs/bin/rollback.sh --list
/opt/elitebgs/bin/rollback.sh                       # the release before the current one
/opt/elitebgs/bin/rollback.sh elitebgs-9.0.0-<commit>
```

This doesn't undo data migrations. Check whether the older code can read the migrated data before rolling back past one.

## Day to day

- Status and logs: `systemctl status 'elitebgs-*'`, `journalctl -u elitebgs-backend -f`. Logs go only to journald. To keep about four weeks, set `MaxRetentionSec=4week` in `/etc/systemd/journald.conf`.
- Health: `/opt/elitebgs/bin/healthcheck.sh`. Each service answers `GET /health` on localhost only: the backend checks MongoDB and reports Redis, the listeners report their last EDDN message or tick, and the bot whether it is logged in. nginx doesn't pass `/health` on, so it isn't public.
- Restart everything: `systemctl restart elitebgs.target`.
- Certificates renew through certbot's timer, which reloads nginx.
- Hardening check: `systemd-analyze security elitebgs-backend`.

## What nginx does

- Serves `frontend/dist`. Unknown paths get `index.html` (the website does its own routing), limited to 120 page loads a minute per client IP (burst 60), as the old frontend server did. `/assets/` files carry content hashes and are cached for a year. `index.html` is never cached.
- Proxies `/api`, `/auth` and `/frontend` to the backend over a keep-alive connection, replacing `X-Forwarded-For` with the client's address. A coarse limit of 20 requests a second per IP (burst 100) sits in front of the backend's own limits (`API_RATE_LIMIT`, `ACCOUNT_RATE_LIMIT`).
- Adds HSTS, `nosniff`, `X-Frame-Options: DENY`, a referrer policy, a permissions policy and `Cross-Origin-Opener-Policy` to every response, and hides `X-Powered-By`. The website gets a Content Security Policy that allows scripts only from the site itself. Styles may be inline because Vuetify and ECharts need it. Connections are allowed to the site itself and Bugsnag. Proxied responses get no CSP from nginx: the backend sets its own where it serves anything a browser renders (chart SVGs).
- TLS 1.2 and 1.3 only, HTTP/2, and a 64 KB request body limit.

Run `deploy/check.sh` after changing anything in `deploy/`. It needs shellcheck, systemd-analyze, openssl and Docker or Podman.

## Not yet done

- A GitHub Actions workflow that builds the tarball and deploys it, with a `production` environment and a restricted deploy key. It waits until a host is chosen.
- Secrets from SOPS (age) instead of hand-written credential files.
- Graceful shutdown: on stop the services exit straight away. systemd waits up to 30 seconds. The listener's transactions are atomic, so a message being processed at that moment is lost, not half-written.
