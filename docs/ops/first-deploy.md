# Going live from a development database

The steps, in order, for putting Elite BGS on a production host with the data from a development machine. Use it when the development database is already seeded (from Spansh, as in [seeding.md](seeding.md), and kept current by its own EDDN listener), and production should start from that copy and then keep itself up to date. [deploy.md](deploy.md) explains each part in more detail; this page only puts them in order.

The examples use `elitebgs.example` for a domain of its own and `example.org/elitebgs` for a site under a path of an existing domain. Replace them with yours.

## Before you start

- **Domain or path.** Elite BGS can have a (sub)domain of its own, or sit under a path of a site the host already serves ([Sharing a domain](deploy.md#sharing-a-domain)). On a host that already runs other sites, use `--existing-server` either way, and add Elite BGS to a server block you write or already have. Without it, `install.sh` writes its own server blocks and runs certbot.
- **Discord.** The Discord application needs the production redirect URL: `https://elitebgs.example/auth/discord/callback`, or `https://example.org/elitebgs/auth/discord/callback` under a path. It can be a new application or the development one; have its client ID and secret ready ([discord-auth.md](discord-auth.md)).
- **Versions.** Use the same PostgreSQL major in production as in development (19, see [versions.md](versions.md)): a dump made by a newer `pg_dump` may not restore with an older `pg_restore`.

## 1. Dump the development database

On the development machine, with the compose PostgreSQL:

```sh
mkdir -p ~/elitebgs-deploy
docker compose -f dev/compose.yaml --env-file .env exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -Fc --no-owner --no-privileges --exclude-schema="test_*" --exclude-table-data=public.sessions elite_bgs' \
  > ~/elitebgs-deploy/elite_bgs.dump
scp ~/elitebgs-deploy/elite_bgs.dump you@host:/var/tmp/
```

With Podman, or for a PostgreSQL container started another way, run the same command with `podman exec` and the container's name (`podman ps` lists it):

```sh
podman exec -i <container> sh -c \
  'pg_dump -U "$POSTGRES_USER" -Fc --no-owner --no-privileges --exclude-schema="test_*" --exclude-table-data=public.sessions elite_bgs' \
  > ~/elitebgs-deploy/elite_bgs.dump
```

- `--exclude-schema='test_*'` leaves out the schemas the test suites create in the same database.
- `--exclude-table-data=public.sessions` leaves out development logins.
- The users table comes along, so whoever is an administrator in development is one in production too. Treat the file as private, and delete it once restored.

A database seeded from Spansh's December 2026 dump gives a dump of about 180 MB, which restores to about 2.1 GB.

## 2. Install the prerequisites

On the host, as root:

```sh
apt update && apt install -y git curl ca-certificates postgresql-common

# Node 26 from NodeSource: read the script before running it
curl -fsSL https://deb.nodesource.com/setup_26.x -o /tmp/nodesource_setup.sh
less /tmp/nodesource_setup.sh && bash /tmp/nodesource_setup.sh
apt install -y nodejs && node --version        # must say v26

# PostgreSQL 19 from the PostgreSQL project's apt repository
/usr/share/postgresql-common/pgdg/apt.postgresql.org.sh
apt install -y postgresql-19
```

Redis isn't needed: the cache is off unless `REDIS_ENABLED` is set.

## 3. Clone the repository and run install.sh

Clone as your normal login user, not root. Releases are built from this checkout; `/opt/elitebgs` holds only the root-owned releases that `deploy.sh` manages.

```sh
mkdir -p ~/src && cd ~/src && git clone https://github.com/vanderaj/elitebgs.git && cd elitebgs
```

Then, from the checkout:

```sh
# a domain of its own, in a server block of your own
sudo deploy/scripts/install.sh --domain elitebgs.example --existing-server
# or under a path of an existing site
sudo deploy/scripts/install.sh --domain example.org --path /elitebgs --existing-server
```

Add `--harden` (fail2ban and unattended upgrades) and `--firewall` (ufw) only on a fresh host without its own. The script creates the `elitebgs` user, `/opt/elitebgs`, empty credential files in `/etc/elitebgs/credentials/`, the systemd units and the nginx snippets. If it finds ModSecurity, it writes `/etc/nginx/elitebgs-before-crs.conf` too. It starts nothing and doesn't touch the database.

Then connect nginx:

1. In the port 443 server block for the domain, add `include snippets/elitebgs-locations.conf;`. For a domain of its own, that is a new server block with its certificate.
2. With ModSecurity and the OWASP Core Rule Set, add `Include /etc/nginx/elitebgs-before-crs.conf` **above** the Core Rule Set's includes ([With ModSecurity](deploy.md#with-modsecurity-and-the-owasp-core-rule-set)). For the first days, uncomment the detection-only rule in that file, so false positives are logged rather than blocked.
3. `nginx -t && systemctl reload nginx`.

## 4. Create the database and restore the dump

As root:

```sh
sudo -u postgres createuser elitebgs
sudo -u postgres createdb --owner elitebgs elite_bgs
chgrp elitebgs /var/tmp/elite_bgs.dump && chmod 0640 /var/tmp/elite_bgs.dump
sudo -u elitebgs pg_restore --no-owner --no-privileges --exit-on-error -d elite_bgs /var/tmp/elite_bgs.dump
```

Check it, then delete the dump:

```sh
sudo -u elitebgs psql elite_bgs -c "SELECT (SELECT count(*) FROM systems) AS systems, (SELECT count(*) FROM stations) AS stations, (SELECT count(*) FROM schema_migrations) AS migrations"
sudo -u elitebgs psql elite_bgs -c 'TABLE configs'
rm /var/tmp/elite_bgs.dump
```

The `configs` row comes from development: check its software lists and `time_offset` are what production should use. The services connect over the Unix socket as `elitebgs`, so there is no database password.

## 5. Write the settings and enable the services

`/etc/elitebgs/backend.env` (not secret):

```sh
POSTGRES_URL=postgresql:///elite_bgs?host=/run/postgresql
PUBLIC_URL=https://elitebgs.example            # or https://example.org/elitebgs
DISCORD_CLIENT_ID=<client id>
```

`/etc/elitebgs/credentials/backend.env` (secret; `install.sh` created it with mode 0600):

```sh
SESSION_SECRET=<the output of: openssl rand -hex 32>
DISCORD_CLIENT_SECRET=<client secret>
```

`/etc/elitebgs/eddn-listener.env` and `/etc/elitebgs/tick-listener.env` each need only the same `POSTGRES_URL`; their credential files can stay empty. The rest of the settings are in [`.env.example`](../../.env.example) and [Configure the services](deploy.md#2-configure-the-services).

```sh
systemctl enable elitebgs-backend elitebgs-eddn-listener elitebgs-tick-listener
systemctl enable elitebgs-guild-bot    # only with a Discord server for admin notices
```

## 6. Build a release

As your normal user, in the checkout:

```sh
cd ~/src/elitebgs
VUE_APP_BUGSNAG_ENABLED=false deploy/scripts/build-release.sh ~/releases
# under a path, add the path with slashes at both ends:
VUE_APP_BUGSNAG_ENABLED=false VUE_APP_BASE_PATH=/elitebgs/ deploy/scripts/build-release.sh ~/releases
```

Building on the host itself means the native modules (zeromq, @resvg/resvg-js) match it. The frontend build is the step that needs the most memory: on a small VPS, add swap first. If `npm ci` stops while compiling zeromq, `apt install build-essential` and try again.

## 7. Deploy

As root:

```sh
/opt/elitebgs/bin/deploy.sh --url https://elitebgs.example/ ~you/releases/elitebgs-9.0.0-<commit>.tar.gz
```

It unpacks the release, applies any migrations the release has and the dump doesn't, switches `/opt/elitebgs/current`, starts the enabled services, and waits for each one's `/health` and the front page, switching back if a check fails ([Deploy](deploy.md#4-deploy)).

## 8. Check it

```sh
/opt/elitebgs/bin/healthcheck.sh
systemctl status 'elitebgs-*'
journalctl -u elitebgs-eddn-listener -f       # EDDN messages arrive within seconds
```

Then open the site, sign in with Discord, and open Administration, Health tab. The enabled services should be Up, with EDDN messages per minute climbing. A guild bot that isn't running shows as not answering.

## 9. Let it look after itself

- **Data:** the EDDN listener keeps systems, factions and stations current, and the tick listener fills in missed ticks each time it connects. Anything not visited since the dump is updated when players visit it.
- **Backups and disk space:** the nightly `pg_dump` and the disk warning in [Backups](deploy.md#backups) and [Disk space](deploy.md#disk-space).
- **Logs:** `MaxRetentionSec=4week` in `/etc/systemd/journald.conf` keeps about four weeks ([Day to day](deploy.md#day-to-day)).
- **Security updates:** unattended upgrades, if the host doesn't have them already.
- **ModSecurity:** after a few quiet days, comment the detection-only rule out again so the Core Rule Set blocks rather than only logs.
- **Updates to Elite BGS:** `git pull` in the checkout, then steps 6 and 7.
