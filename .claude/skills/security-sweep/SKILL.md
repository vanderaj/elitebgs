---
name: security-sweep
description: Run a security review of the Elite BGS codebase or a part of it (dependencies, secrets, auth/session, input handling, NoSQL injection, XSS, headers, rate limiting, CI/CD and deployment hardening) and fix what's found. Use at the end of every phase, before releases, when touching auth, sessions, user input, the public API, the MCP server or deploy config, or when asked about vulnerabilities, CVEs, OWASP or hardening.
---

# Security sweep

Use the OWASP ASVS (current version) and the OWASP API Security Top 10 as the checklist. The built-in `/security-review` command covers diffs. This skill is the whole-repo, project-specific pass.

## Tools (ask before installing anything missing)

```bash
npm audit --omit=dev --json          # in every package (or workspace root)
npx osv-scanner -r .                 # or the osv-scanner binary
gitleaks detect --no-banner          # working tree; `gitleaks git` for history
semgrep --config p/javascript --config p/typescript --config p/nodejs --config p/expressjs --config p/owasp-top-ten
npx @redocly/cli lint openapi/openapi.yaml   # once the spec exists
systemd-analyze security elitebgs-*  # on the host, for deploy units
```

CodeQL and Dependabot run in GitHub Actions (set them up if they're missing).

## Project-specific checks

- **Secrets:** nothing committed (see `secrets-config`). Check history for past `secrets.js` or `.env` commits. If any are found, the credentials must be rotated: tell the user.
- **Code execution and SVG:** look for `eval`, `new Function`, `vm`, and template rendering of untrusted input. `backend/src/routes/chart_generator.ts` renders SVG that contains player-supplied names: check they stay escaped (`chart-generator.test.ts` has a hostile name), that `format=svg` responses keep their sandboxing `Content-Security-Policy` and `nosniff`. It reads its data through the API's query functions in `backend/src/api/`, not over HTTP.
- **SQL injection:** every query goes through Kysely with values as parameters. Look for `sql.raw`, `sql.ref`/`sql.id` or string-built SQL fed from `req.query`/`req.body`, for `LIKE` patterns built from user input without escaping `%`, `_` and `\` (`startsWith()` and `containing()` in `backend/src/data/pg.ts` do it), and for ids that skip `validIds()`. Request bodies must be validated to plain strings and numbers before they reach a data module.
- **Auth and session:**
  - passport upgraded (session fixation), `req.session.regenerate` on login.
  - Cookie flags: `secure` (always on an https `PUBLIC_URL`), `httpOnly`, `sameSite=lax`, and a prefix from `sessionCookieFor()` (`backend/src/modules/security/session_cookie.ts`): `__Host-` when the site has its domain to itself, `__Secure-` under a path of a shared domain, since nginx rewrites the cookie's path there and `__Host-` requires `Path=/`.
  - `resave: false`, and a `session_secret` with enough entropy that can be rotated.
  - `trust proxy` set correctly behind nginx.
  - The Discord OAuth `state` parameter (`state: true` on the strategy; `api-v6.test.ts` forges a callback).
  - Admin routes check the role on the server for every request.
  - Logout invalidates the server session.
- **CSRF:** `csrfProtection` and `jsonBodiesOnly` (`backend/src/modules/security/csrf.ts`) guard `/auth` and `/frontend`: state-changing requests only from the site itself (Fetch Metadata `Sec-Fetch-Site`, then the trusted origin from `PUBLIC_URL`, then Origin against Host), JSON bodies only (415 otherwise), and no state change on GET (logout is a POST). SameSite=Lax is the second layer. CodeQL's `js/missing-token-validation` recognises only token libraries (most of them abandoned), so it still flags these routes; dismiss its alerts citing this middleware and `backend/test/csrf.test.ts`, rather than adding session writes to satisfy its heuristic.
- **CORS:** the public `/api` allows any origin **without credentials**; the credentialed `/auth` and `/frontend` routes send no CORS headers at all (checked in `csrf.test.ts`). Never add `credentials: true` or a reflected origin.
- **Headers:** `helmet` (or nginx) with a CSP that fits Vuetify/ECharts (no `unsafe-eval`), HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors`.
- **Rate limiting and abuse:** per-IP limits for the public API and MCP (in memory; a shared store such as Redis only if there is ever more than one backend process), limits on page size and history window, request body limits, timeouts on outbound calls (EDDN status, Discord, guild_bot).
- **Error handling:** no stack traces or internal errors in production responses. Bugsnag metadata must not include cookies, tokens or session data.
- **Supply chain:** no git/fork dependencies, lockfiles committed, `npm ci` in CI, GitHub Actions pinned to SHAs with minimal `permissions:`, `ignore-scripts` considered for CI installs.
- **Data from EDDN is untrusted:** frames inflate through `decodeFrame()` (`eddn_listener/src/eddn/frame.ts`, capped at 2 MiB); validate the schema and size, reject unexpected types, and never let it reach HTML unescaped (faction/system names are rendered in the UI).
- **Infrastructure:** PostgreSQL (and Redis, if used) bound to localhost with auth on (peer authentication over the Unix socket for PostgreSQL), a TLS-only edge, firewall rules, systemd hardening (see `deploy-vps`).
- **MCP server:** read-only tools, input schemas with bounds, rate limits, no tool that reaches internal or admin endpoints, output treated as data (prompt-injection-safe descriptions, with no instructions taken from DB content).

## Output

For each finding: severity (with reasoning, based on reachability and impact), location (`file:line`), how it can be exploited, and the fix. Fix the clear ones in focused commits with a regression test (see `api-tests`). List the rest for the user with a recommendation. Re-run the tools to confirm. Never claim something is fixed without showing the re-run.
