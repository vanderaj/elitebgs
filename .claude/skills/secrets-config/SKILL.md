---
name: secrets-config
description: Add, rename, rotate or remove a secret or config setting for any Elite BGS service, and migrate services off secrets.js to validated environment config (.env now, SOPS later). Use whenever code needs a new credential, token, URL or flag, when touching secrets.js, processVars.js or .env, when setting up GitHub Actions secrets, or when the user asks how SOPS works.
---

# Secrets and configuration

## Target design

1. Each service loads config **once**, from `process.env`, in `config.(js|ts)`. The config is validated with a schema (zod), and the process exits at startup with a clear message naming any missing or invalid key (never its value). No other module reads `process.env` or `require('./secrets')`.
2. Variable names are `UPPER_SNAKE`, prefixed by area: `POSTGRES_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `REDIS_URL`, `SESSION_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `BUGSNAG_API_KEY`, `GUILD_BOT_URL`, etc. Booleans are `true`/`false` strings, parsed by the schema.
3. Secrets and plain config share one schema but are marked differently. Plain config (ports, hosts) can have defaults. Secrets never do.
4. Sources, by stage:
   - **Local dev, now:** a gitignored `.env` at the repo root (`chmod 600`), loaded by `node --env-file=.env`. That's built into Node, so there's no dotenv dependency. A tracked `.env.example` lists every key with placeholder values and a one-line comment.
   - **Target:** `secrets/<env>.enc.env` encrypted with **SOPS + age**, committed to git. Dev decrypts to the environment with `sops exec-env secrets/dev.enc.env '<cmd>'`. CI holds the age private key as a single GitHub secret, and the VPS holds its own age key (root-only). `.sops.yaml` sets the recipients per path.
   - **VPS:** systemd `LoadCredential=` or an `EnvironmentFile=` owned by root, mode 0600. Written by `deploy-vps`, never stored in the repo in plaintext.
5. Browser-exposed values (frontend `VITE_*`) are **public by definition**. Never put a secret in one.

## Adding a key (checklist: do all of these in one change)

1. Add it to the service's config schema (and to the shared config package once it exists).
2. Add it to `.env.example` with a comment.
3. Add it to the user's local `.env`. Ask the user for the value, or generate random ones with `openssl rand -base64 48`. Never echo existing secret values back into the conversation or logs.
4. Once SOPS is in place, `sops secrets/dev.enc.env` (and prod, if the user has the key).
5. Add it to the GitHub environment: tell the user the exact `gh secret set NAME --env production` command. Don't run it unless they've asked, because it changes a shared system.
6. Add it to the systemd unit/credential template in `deploy/`.
7. Update the setup docs (`CONTRIBUTING.md` / `docs/`).

## Migrating a service off `secrets.js`

Map the old keys to the new names (`elite_bgs_db_url` → `POSTGRES_URL` (once `MONGO_URL`), `bugsnag_use` → `BUGSNAG_ENABLED`, `redis_*` → `REDIS_URL` + `REDIS_CACHE_TTL`, ...). Replace every `require('./secrets')` with the config module, delete the `secrets.js` documentation for that service, and keep `.gitignore` entries for `secrets.*` and `.env*` (except `.env.example`). Then `grep -rn "secrets')" <service>` must return nothing.

## Hygiene checks (run after any change here)

- `git ls-files | grep -Ei '(^|/)(\.env|secrets\.)'` shows only `.env.example` and `*.enc.env`.
- `gitleaks detect --no-banner` (install it if missing, after asking) is clean on the working tree. Run `gitleaks git` over history when auditing.
- No secret appears in log output, error responses, the Bugsnag metadata, or the frontend bundle (`grep` the `dist/` output for known key prefixes).
- Session secret, Discord secret and DB passwords are rotated if they were ever committed. Tell the user; rotating is their call.

## Teaching SOPS

The user is learning SOPS as the project goes. When SOPS comes up, explain the relevant piece briefly and concretely: what age keys are, what `.sops.yaml` creation rules do, how `sops edit`, `sops exec-env` and `updatekeys` work, how to rotate a recipient, and why committing encrypted files is safe. Link the upstream docs (getsops.io, age-encryption.org). Show the real commands for this repo.
