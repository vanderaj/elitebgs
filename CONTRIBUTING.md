# Elite BGS Installation, Development, and Contribution Guide

Thank you for contributing to this project. All contributions are welcome. Please follow these guidelines to contribute to Elite BGS.

## How Elite BGS fits together

| Service | What it does | Dev port | Prod port |
| -- | -- | -- | -- |
| `dev_proxy` | Development only: one address (`http://localhost:3010`) for the whole site. Sends `/api`, `/auth` and `/frontend` to the backend, everything else to the frontend | 3010 | — |
| `backend` | The Elite BGS REST API, Discord login and sessions. Read-only over the BGS data | 3011 | 4011 |
| `frontend` | The website (Vue 3, Vuetify, TypeScript, built with Vite). In development Vite serves it; in production nginx serves the build | 3012 | — |
| `eddn_listener` | Listens to the [EDDN](https://github.com/EDCD/EDDN) feed and stores systems, factions and stations, with history | 3013 | 4013 |
| `tick_listener` | Records the daily BGS tick from [tick.edcd.io](https://tick.edcd.io/) | 3014 | 4014 |
| `guild_bot` | Optional: posts admin notifications to a Discord server you run. This is not BGS Bot | 3015 | 4015 |

Debug ports (Node inspector, dev mode only): backend 9129, eddn_listener 9329, tick_listener 9429, guild_bot 9529.

## Requirements

- Git and a GitHub account
- Node.js: each package pins its major in `.node-version` (backend 26, the others 24 until they are upgraded). With fnm and `--use-on-cd`, the right version is picked up when you `cd` into a package; `fnm install` fetches it.
- A container runtime for MongoDB and Redis: Docker (on WSL, turn on WSL integration for your distro in Docker Desktop) or Podman with `podman-compose`
- A Discord application for login (see [Discord login](#discord-login))
- Optional: a Bugsnag account for crash reporting, and a Discord server for `guild_bot` notifications

The steps below were tested on Fedora 44 under WSL2 and should work on any recent Linux or macOS.

## Get the code

Fork the repository on GitHub, then:

```console
git clone git@github.com:<your-username>/elitebgs.git
cd elitebgs
```

Each service is its own npm package. Install the ones you need (or all of them):

```console
for d in backend eddn_listener frontend guild_bot tick_listener dev_proxy; do (cd $d && npm ci); done
```

## Configure

All settings come from environment variables. For local development they live in a `.env` file at the repository root, which every service reads. A `<service>/.env` file overrides it for that service only. Variables already set in your shell win over both.

```console
cp .env.example .env
chmod 600 .env
```

Then edit `.env`. Every variable is described in [`.env.example`](.env.example). At minimum:

- Replace every `change-me-*` value with a random one (`openssl rand -base64 48`). Use the same value for `MONGO_APP_PASSWORD` and `MONGO_PASSWORD`, and put the Redis password in `REDIS_URL` too.
- Set `SESSION_SECRET` (at least 32 characters). Changing it later logs everyone out.
- Set `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` (see below).

A service that is missing a setting refuses to start and names the missing variables. It never prints their values.

Never commit `.env`. Variables starting with `VUE_APP_` are built into the public website bundle, so never put a secret in one.

### Discord login

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and create an application (for example `elitebgs-dev`).
2. Under OAuth2, add the redirect `http://localhost:3010/auth/discord/callback` for development, or `<PUBLIC_URL>/auth/discord/callback` for production (`PUBLIC_URL` is the site's address, such as `https://bgs.example.org`).
3. Copy the client ID and client secret into `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`.

Production setup, making the first administrator, and the optional `guild_bot` are in [docs/ops/discord-auth.md](docs/ops/discord-auth.md).

## Start MongoDB and Redis

```console
docker compose -f dev/compose.yaml --env-file .env up -d --wait
```

This starts MongoDB 9.0 and Redis 8, listening only on `127.0.0.1`. On first start it:

- creates the `elite_bgs` database and an application user with access to it (and to the test databases),
- sets up a single-node replica set (the EDDN listener writes in transactions, which need one),
- adds the `configs` document described below.

Stop them with `docker compose -f dev/compose.yaml down`. Add `-v` to delete the data as well.

If you have a data volume from an older setup (MongoDB 8.0), either delete it with `down -v`, or upgrade it as described in [docs/ops/versions.md](docs/ops/versions.md). The application user's grants come from `dev/mongo-init/01-app-user.js`, which runs only on a fresh volume: on an old one, grant any test database that's missing by hand.

### The `configs` document

`eddn_listener` reads one document from the `configs` collection:

| Field | Meaning |
| -- | -- |
| `time_offset` | Milliseconds into the future a message timestamp may be before it's rejected |
| `blacklisted_software` | Regular expressions for software names whose messages are rejected |
| `version_software` | `{ name, version }` pairs: messages from older versions of that software are rejected |
| `whitelisted_software` | Regular expressions for software allowed to send data. **The listener rejects everything if this list is empty**, so the default is `[".*"]` (allow all) |
| `guild_id`, `admin_channel_id`, `user_role_id` | Discord server, channel and role for `guild_bot` notifications. Leave blank if you don't use it |

## Run

```console
npm run start:dev          # backend, eddn_listener, frontend, guild_bot and tick_listener
npm start --prefix dev_proxy
```

Then browse to `http://localhost:3010`. To run one service, use `npm run start:dev:<service>`, for example `npm run start:dev:backend`.

`eddn_listener` connects to the live EDDN feed and stores real data. Start only the services you need if you want a quiet database.

`tick_listener` records ticks from tick.edcd.io. Whenever it connects, it also fetches tick.edcd.io's tick history and stores any ticks it doesn't have, so on a new database it loads every tick since 2018 within a few seconds.

A new database has no systems, factions or stations until players visit them. To fill it with the whole populated galaxy, import a Spansh dump as described in [docs/ops/seeding.md](docs/ops/seeding.md).

## Test

The tests need MongoDB from `dev/compose.yaml`. Each package uses its own test database (`elite_bgs_test`, `elite_bgs_test_listener`, `elite_bgs_test_tick`, `elite_bgs_test_guild`). Run `npm test` in `backend`, `eddn_listener`, `tick_listener` or `guild_bot`. For the backend:

```console
cd backend
npm test                                   # everything
npx vitest run test/auth.test.js           # one file
npx vitest run -t "by name"                # tests whose name matches
```

API responses are pinned by snapshot tests built from real EDDN data in `test/fixtures`, and every response is checked against the OpenAPI spec. If you change an API response on purpose, update the snapshots with `npx vitest run -u` and explain the change in your pull request.

### The API specification

The public API is defined by the OpenAPI 3.1 spec in `openapi/`. The backend validates query parameters against it and the tests validate responses against it, so a change to a route, parameter or response field starts there:

```console
cd openapi && npm ci
# edit openapi.yaml, paths/*.yaml or components/**/*.yaml, then:
npm run lint
npm run bundle      # rewrites dist/openapi.json, which the backend loads; commit it
```

CI fails if `dist/openapi.json` does not match the YAML.

To rebuild the fixtures from a fresh sample of EDDN:

```console
cd tools/eddn-capture && npm ci && node capture.js --minutes 30 --out /tmp/capture.ndjson.gz
cd ../.. && node tools/fixtures/build.js --capture /tmp/capture.ndjson.gz
```

Lint any package with `npm run lint`.

## Optional integrations

### Redis caching

Set `REDIS_ENABLED=true` and `REDIS_URL` in `.env`. `REDIS_CACHE_TTL` is the cache lifetime in seconds.

### Admin notifications with `guild_bot`

1. In the Discord Developer Portal, add a bot to your application and copy its token into `DISCORD_BOT_TOKEN`. Under **Privileged Gateway Intents**, turn on **Server Members Intent**: without it the bot never hears about members joining.
2. Invite the bot to your server with the **Manage Roles** permission (its role must be above the user role) and access to the admin channel.
3. Set `GUILD_BOT_ENABLED=true`, `GUILD_BOT_URL` (default `http://localhost:3015`) and `GUILD_BOT_SECRET` (generate one with `openssl rand -hex 32`). The backend and the bot must share the same secret.
4. Set `guild_id`, `admin_channel_id` and `user_role_id` in the `configs` document.

The bot announces new website users and new Discord members in the admin channel, and gives members who join the user role. It acts only in the `guild_id` server and never pings anyone.

### Crash reporting with Bugsnag

Set `BUGSNAG_ENABLED=true` and `BUGSNAG_API_KEY`. Use a `<service>/.env` file to give each service its own Bugsnag project. For the website itself, set `VUE_APP_BUGSNAG_ENABLED=true` and `VUE_APP_BUGSNAG_API_KEY` (this key is public).

## Production

Production runs on Debian 13 with systemd: one unit per service, under its own user, with secrets supplied as systemd credentials. nginx terminates TLS, serves the built website and proxies `/api`, `/auth` and `/frontend` to the backend. Every service listens only on localhost, on the production ports above. [docs/ops/deploy.md](docs/ops/deploy.md) covers setting up a host, building a release, deploying it and rolling back; the files are in `deploy/`.

The login, account and admin routes are rate limited per client IP (`ACCOUNT_RATE_LIMIT` requests per 15 minutes), and the public API per minute (`API_RATE_LIMIT`). The backend takes the client IP from `X-Forwarded-For` only when the request comes from a proxy that `TRUST_PROXY` trusts. The default, `loopback`, is right for nginx on the same host.

## Contributing fixes and enhancements back to Elite BGS

Elite BGS is an open-source project and relies upon contributors such as yourself fixing issues or creating new features for the benefit of all. Elite BGS follows standard GitHub industry practices, including that new fixes or features should be in their branch and committed via a pull request. GitHub has many excellent articles on how to install and get going with pull requests and branches.

### Working on a branch

Find an issue you want to fix or enhance, and let folks know that you want to work on it. Create a new branch for your issue or enhancement:

`git checkout -b [name-of-your-new-branch]`

### Create a pull request for your issue fix or enhancement

After you have made the necessary changes and committed them, push them to your forked repository. Then create a pull request to the `master` base branch.

I will review the PR and might ask to make changes before accepting them.
