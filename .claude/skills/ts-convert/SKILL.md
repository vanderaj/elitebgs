---
name: ts-convert
description: Convert an Elite BGS Node service (backend, eddn_listener, tick_listener, guild_bot, dev_proxy) or a file in it from CommonJS JavaScript to strict TypeScript ES modules, and keep tick_detector's TypeScript current. Use during the TypeScript conversion phase, when adding new backend code after that phase starts, or when asked about tsconfig, typing Mongoose models or module boundaries.
---

# TypeScript conversion (backend services)

This is phase 2. Services are **already upgraded** (see `dep-upgrade`) and covered by tests (see `api-tests`) before conversion. Conversion must not change behaviour, so the characterization and contract tests must stay green with no snapshot updates.

## Conventions

- **ESM** (`"type": "module"`), `module`/`moduleResolution: "NodeNext"`, target the Node LTS's ES level, `strict: true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`.
- Build with `tsc` to `dist/` (or `tsup` if the user prefers bundling). Run in dev with `node --watch --env-file=.env --import tsx src/index.ts` or the `tsx watch` equivalent. `ts-node` and `nodemon` are not needed.
- One shared `tsconfig.base.json` at the repo root, extended by each package. Same for the ESLint flat config (`typescript-eslint` strict-type-checked) and Prettier.
- No `any`. `unknown` + narrowing at boundaries. `// @ts-expect-error` only with a reason. The current `@ts-ignore`s in `tick_detector/src/index.ts` go away once config is validated by the schema.
- Boundaries are typed from schemas, never hand-written twice:
  - HTTP: request/response types generated from the OpenAPI spec (`openapi-typescript`), or zod schemas the spec is generated from. Pick one direction per the `openapi` skill.
  - Config: inferred from the zod config schema (see `secrets-config`).
  - Mongo: Mongoose schemas with `InferSchemaType`, or explicit interfaces plus `Schema<T>`. `.lean()` results get lean types.
  - EDDN messages: typed from the EDDN journal JSON schema, validated at runtime before use.
- Errors: a small typed error hierarchy (`NotFound`, `BadRequest`, ...) mapped to HTTP responses in a single error middleware.

## Procedure per service

1. Add `tsconfig.json`, switch scripts, and rename `bin/start.js` → `src/index.ts`. Keep the folder structure for now; architecture changes come in phase 3.
2. Convert leaf modules first (utilities, models), then routes, then the server/bootstrap. Commit in small steps with tests passing at each one.
3. Replace `require` with `import`, and `module.exports` with named exports. Remove `'use strict'`. Keep the Apache-2.0 license headers.
4. `npx tsc --noEmit`, lint, tests, and a `dev-stack` smoke test.
5. Update `deploy/systemd` `ExecStart` to the `dist/` entry point and the CI build step.

## Shared code

Duplicated models, `db`, `bugsnag` and config modules are expected while converting. Convert each copy the same way and note the duplicate. Phase 3 (architecture) extracts them into a shared workspace package. If the user wants to bring that forward, do it before converting the second service, not after the fifth.
