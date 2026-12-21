---
name: deploy-vps
description: Build and maintain Elite BGS deployment, with systemd units, deploy scripts and GitHub Actions workflows that ship to the Debian 13 production VPS (and mirror it on Fedora 44 dev). Use when writing or changing deploy/, .github/workflows/deploy*, systemd units, nginx/reverse-proxy config, rollback, health checks, or when replacing pm2.
---

# Deploying to the Debian 13 VPS

pm2 is gone. **systemd** runs every service; nginx serves the built frontend (there is no frontend Node server). What exists is described in `docs/ops/deploy.md`; run `deploy/check.sh` after any change in `deploy/`. Production is a Debian 13 VPS that the user hosts. Dev is Fedora 44 on WSL2.

## Never without explicit confirmation

Running a deploy, SSHing to the VPS, restarting production services, changing GitHub secrets/environments, or rotating credentials. Prepare the commands and let the user approve each one.

## Layout (create under `deploy/`)

- `deploy/systemd/elitebgs-<service>.service`: one unit per long-running service (backend, eddn-listener, tick-listener, guild-bot, later mcp). Template units are fine if they're simpler.
- `deploy/scripts/`: `install.sh` (first-time host setup, idempotent), `deploy.sh` (release), `rollback.sh`, `healthcheck.sh`. Use POSIX shell with `set -euo pipefail` and shellcheck-clean code.
- `deploy/nginx/` (or Caddy): TLS termination and the reverse proxy for `/api`, `/auth`, `/mcp`, static frontend. Security headers and rate limits at the edge.

## systemd unit baseline

Every unit runs as a dedicated non-login user (`elitebgs`), and includes:

```
[Service]
Type=simple   # or notify if the app supports sd_notify
ExecStart=/usr/bin/node --enable-source-maps /opt/elitebgs/current/<service>/dist/index.js
WorkingDirectory=/opt/elitebgs/current/<service>
EnvironmentFile=/etc/elitebgs/<service>.env        # non-secret config
LoadCredential=secrets.env:/etc/elitebgs/credentials/<service>.env   # root:root 0600
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
LockPersonality=yes
MemoryDenyWriteExecute=no   # V8 JIT needs W+X
SystemCallArchitectures=native
CapabilityBoundingSet=
ReadWritePaths=/var/lib/elitebgs/<service>
```

The app reads secrets from `$CREDENTIALS_DIRECTORY/secrets.env` (support this in the config loader alongside `process.env`). Check hardening with `systemd-analyze security elitebgs-<service>` and aim for "OK" or better. Logs go to journald (`journalctl -u elitebgs-*`), with no log files in the app directory.

## Release model

- CI builds and tests, then produces one versioned artifact (a tarball with `node_modules` from `npm ci --omit=dev`, or a per-service build).
- `deploy.sh`:
  1. uploads to `/opt/elitebgs/releases/<git-sha>/`
  2. installs credentials decrypted from SOPS on the host with the host's own age key, or written from GitHub secrets
  3. runs any DB migrations
  4. switches the `/opt/elitebgs/current` symlink atomically
  5. restarts the units
  6. runs `healthcheck.sh`
  7. rolls back automatically on failure
- It keeps the last N releases.
- Health endpoints: `eddn_listener`, `tick_listener` and `guild_bot` serve `GET /health` (200 or 503; the listeners report their last message or tick, the bot whether it is logged in to Discord). The backend's checks PostgreSQL (503 when it doesn't answer) and reports Redis; the eddn-listener's also checks PostgreSQL.

## GitHub Actions

- `deploy.yml` is triggered manually (`workflow_dispatch`) or by a tag. It uses a `production` environment with required reviewers.
- SSH uses a deploy-only key restricted on the VPS (`command=` or a dedicated user with a `sudoers` rule that allows only `deploy.sh`). Pin `known_hosts` instead of disabling host checking.
- Pin third-party actions to commit SHAs. Set `permissions:` to the minimum per job.
- Secrets reach the job only through `secrets.*`. Never `echo` them, and mask anything derived from them.

## Fedora dev parity

Under WSL, systemd may not be enabled. Offer the same units as `systemctl --user` units if the user turns on systemd in `/etc/wsl.conf`. Otherwise run the services with npm scripts (see `dev-stack`). Keep paths and env names identical, so the units are tested in one place.

## Debian 13 specifics

Install the versions in `docs/ops/versions.md`: Node from NodeSource or the official tarball, pinned to the LTS major (Debian's own package lags); PostgreSQL from Debian (17) or the PGDG repo (19), with an `elitebgs` role and `elite_bgs` database reached over the Unix socket with peer authentication (`deploy.sh` applies the schema migrations); Redis 8 only if the optional cache is wanted (Redis's apt repo or Debian's packages if they're new enough). Configure `unattended-upgrades`, `ufw`/nftables to allow only 22/80/443, fail2ban or an equivalent on SSH, and keep PostgreSQL/Redis, if installed, bound to localhost with auth on.
