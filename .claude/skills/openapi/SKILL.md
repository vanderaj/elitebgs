---
name: openapi
description: Create and maintain the Elite BGS OpenAPI 3.1 specification for every public endpoint, replacing the old Swagger 2 JSDoc docs, keep it accurate against real responses, lint it, and serve the docs page. Use when adding or changing any API route, parameter or response shape, when working on API docs or the API docs page, or when generating clients or MCP tools from the API.
---

# OpenAPI 3.1 spec

## Source of truth

- The spec lives in `openapi/` as YAML: `openapi.yaml` plus split files for `paths/`, `components/schemas/`, `components/parameters/`, `components/responses/`. Bundle it with `npx @redocly/cli bundle`.
- **Spec-first:** a route change and its spec change land in the same commit. The legacy `swaggerDefinitions/*`, JSDoc `@swagger` blocks, `swagger.js`, `swagger-jsdoc` and `@types/swagger-schema-official` are deleted once the spec covers the route.
- Validate requests at runtime from the spec (e.g. `express-openapi-validator`) or from zod schemas generated in step with it. Either way, the spec and the validation must not drift.

## Current state (2026-12-20)

The first spec is written and the Swagger 2 code is gone. Workflow for a change:

1. Edit the YAML under `openapi/` (one file per schema, parameter, response, path).
2. `npm run bundle --prefix openapi` and commit `openapi/dist/openapi.json` with the route change. CI's `npm run check` fails on a stale bundle.
3. The backend validates query strings from the bundle (`backend/src/modules/openapi`), so a new parameter must be in the spec or it is ignored unchecked. Path params are matched by Express routes, not the validator.
4. `backend/test/api-v6.test.js` validates every response against the spec with strict schemas (`additionalProperties`/`unevaluatedProperties: false`). Add a case for each new parameter or field.
5. `/auth/*` and `/frontend/*` are session routes used only by the site; they are left out of the public spec on purpose.
6. Redocly runs with telemetry off (`REDOCLY_TELEMETRY=off` in the scripts). Keep it off.

## Building the first spec (from Swagger 2, done)

1. Inventory every mounted route from `backend/src/server.ts` and the routers, not just the documented ones. Include `/api/chartgenerator`, `/api/ingameids`, `/frontend/*` (internal: tag it `internal` and decide with the user whether it's public), `/auth/*`.
2. Convert the existing definitions as a starting point, then **correct every detail against real responses** from the local stack with fixtures. Real field names, types, nullability, enums (states, economies, governments, allegiances), date formats, pagination envelope (`docs`, `total`, `limit`, `page`, `pages`, `pagingCounter`, `hasPrevPage`, `hasNextPage`, `prevPage`, `nextPage`), and the error shape.
3. For each operation, give an `operationId` (camelCase, stable; MCP tool names derive from it), a summary, a description, parameters with constraints (`minimum`, `maxLength`, `pattern`, `format: date-time` or epoch ms, whichever the code accepts, and say so), examples, and 200/400/404/429/500 responses.
4. Document behaviour that only the code shows: case-insensitive name matching, `minimal` flags, history windows and their defaults, limits, caching (Redis TTL), and how ticks relate to history.
5. `servers`: production `https://elitebgs.app` and local `http://localhost:3010`.

## Public API requirements

The API is being made publicly usable, so the spec must describe:

- the rate limits and the `RateLimit-*` / `Retry-After` headers
- auth (none for read endpoints; the session cookie only for user/admin routes, which are excluded from the public spec or marked)
- CORS policy
- versioning: Semantic Versioning, major in the path (`/v6`), full version in `info.version` and the `API-Version` header; patch = docs/fixes, minor = additions, major = breaking. Every change gets an entry in `openapi/CHANGELOG.md`
- deprecations (`deprecated: true` plus a `Sunset` header)
- the `info.contact`, license, and terms of service link to the site's T&C page

## Quality gates

```bash
npx @redocly/cli lint openapi/openapi.yaml       # or spectral lint with an OWASP API security ruleset
npx @redocly/cli bundle openapi/openapi.yaml -o backend/dist/openapi.json
```

Contract tests (see `api-tests`) check every response against the spec. Lint must be clean in CI.

## Docs UI

Serve the bundled spec at `/api/ebgs/v6/openapi.json`. Render it with a maintained viewer (Scalar, Redoc or a current swagger-ui) in the frontend's API docs page. Replace the old `frontend/src/components/swagger/*`. Then update the user-facing API overview text (see `user-docs`).
