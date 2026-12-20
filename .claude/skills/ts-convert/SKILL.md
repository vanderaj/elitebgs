---
name: ts-convert
description: Convert an Elite BGS Node service (backend, eddn_listener, tick_listener, guild_bot, dev_proxy) or a file in it from CommonJS JavaScript to strict TypeScript ES modules. Use during the TypeScript conversion phase, when adding new backend code after that phase starts, or when asked about tsconfig, typing Mongoose models or module boundaries.
---

# TypeScript conversion (backend services)

This is phase 2. Services are **already upgraded** (see `dep-upgrade`) and covered by tests (see `api-tests`) before conversion. Conversion must not change behaviour, so the characterization and contract tests must stay green with no snapshot updates.

## Conventions

- **ESM** (`"type": "module"`), `module`/`moduleResolution: "NodeNext"`, target the Node LTS's ES level, `strict: true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`.
- **No build step** (decided with tick_listener, 2026-12-21): Node 26 runs the `.ts` sources directly by stripping types (`node src/index.ts`, `node --watch src/index.ts` in dev; systemd `ExecStart=/usr/bin/node src/index.ts`). `tsc` only type-checks (`noEmit`, `npm run typecheck`, run in CI's lint job). No `dist/`, `tsx`, `ts-node` or `nodemon`. TypeScript and `@types/*` are devDependencies.
- Relative imports carry the **`.ts`** extension (`allowImportingTsExtensions`), as `shared/charts` does. JSON is imported with `with { type: 'json' }` (the service version comes from `package.json` this way).
- One shared `tsconfig.base.json` at the repo root, extended by each package's `tsconfig.json` (add `../shared/load-env.d.ts` to `include`). The ESLint config is the root `eslint.config.base.mjs`: packages aren't workspaces, so it exports `typescriptService({ js, prettier, globals, tseslint, tsconfigRootDir })` and each package passes its own plugin instances. One root `prettier.config.mjs`.
- CommonJS packages that set `module.exports.default` (Bugsnag) are imported as `import BugsnagModule from '@bugsnag/js'; const Bugsnag = BugsnagModule.default`.
- Modules that read config when imported are loaded in tests with `await import()` after the test sets the environment; `import type * as X from '../src/x.ts'` gives their types.
- `tick_listener`, `guild_bot`, `eddn_listener` and `backend` are converted: copy their layout (`src/index.ts`, `config.ts`, `db.ts`, `bugsnag.ts`, `server.ts`, `data/*.ts`).
- Lessons from the backend: supertest types bodies as `any`, so its `eslint.config.mjs` turns the `no-unsafe-*` rules off for `test/**` only. Renaming a test file makes Vitest write a new snapshot file: `git mv` the old `.snap` instead, after checking the new one is byte-identical. `strictTypeChecked` forbids both `x as T` and `x!` for a possibly-missing item, so tests use a `first()` helper that throws. Where `||` deliberately treats `''` or `0` as missing, spell that out (`pageOf`, `statusOf`) instead of switching to `??`. A child process can run a `.ts` script directly (`node file.ts`).
- No `any`. `unknown` + narrowing at boundaries. `// @ts-expect-error` only with a reason.
- Boundaries are typed from schemas, never hand-written twice:
  - HTTP: request/response types generated from the OpenAPI spec (`openapi-typescript`), or zod schemas the spec is generated from. Pick one direction per the `openapi` skill.
  - Config: inferred from the zod config schema (see `secrets-config`).
  - Mongo: Mongoose schemas with `InferSchemaType`, or explicit interfaces plus `Schema<T>`. `.lean()` results get lean types.
  - EDDN messages: zod schemas for the fields the listener reads (`eddn_listener/src/eddn/messages.ts`), validated before use. EDDN's own JSON schema leaves those fields open, so it can't be the source.
- Errors: a small typed error hierarchy (`NotFound`, `BadRequest`, ...) mapped to HTTP responses in a single error middleware.
- **Database access behind query functions** (decided 2026-12-21): a move from MongoDB to PostgreSQL is to be decided before phase 3 (`docs/design/postgres-prototype.md` when it lands). So routes, the listener's message handlers and the bot never call Mongoose directly. Each service gets a small typed data module (`src/data/factions.ts`: `findFactionByName`, `factionHistory`, `upsertSystemPresence`, ...) whose functions take and return plain typed objects, not Mongoose documents or query builders. Aggregation pipelines live only there. Then a database change touches the data modules, not the callers, and the API tests prove nothing else moved.
- **TypeScript stays 5.9** until `typescript-eslint` (peer `<6.1`) and `openapi-typescript` (peer `^5`) accept a newer major. Check both before upgrading; TypeScript 7 (the native compiler) also needs `vue-tsc` support.

## Formatting and code style (user requirement, 2026-12-20)

Every file is reformatted to one known-good standard during the TypeScript phase, and each construct below is written one way, following current practice. Lint rules enforce these where possible, so they don't depend on review.

**Formatting**
- One Prettier 3 config at the repo root (`prettier.config.mjs`) and one `.editorconfig` covering every file type (ts, vue, js, json, md, yaml). Delete the per-package `.prettierrc` copies and their stray `"prettier/prettier"` key.
- The house settings stay unless the user asks otherwise: 2-space indent, no semicolons, single quotes, `printWidth` 120, LF line endings. Change one setting: `trailingComma: "all"`, the Prettier 3 default, which gives cleaner diffs.
- Run Prettier as its own tool (`prettier --check` in CI, format on save), not through `eslint-plugin-prettier`. Use `eslint-config-prettier` to turn off the formatting rules that clash.
- Reformat the whole repo in one formatting-only commit, with no other changes. Add its hash to `.git-blame-ignore-revs` so `git blame` skips it.

**Constructs**
- **Functions:** use `function` declarations for top-level and exported named functions (they hoist and give clear stack traces). Use arrow functions for callbacks, closures and inline handlers. No `function` expressions, and no `.bind(this)`. Rules: `func-style: declaration`, `prefer-arrow-callback`.
- **Closures:** arrow functions that capture `const` bindings. Use `for...of` over index loops that capture a mutable `let`. No IIFEs; modules already give you scope.
- **Enums:** no TypeScript `enum`. Use an `as const` object and derive the union type from it (`type State = (typeof State)[keyof typeof State]`), or a plain string-literal union when no runtime object is needed. Enum-like sets such as faction states and economies come from the FDevIDs data this way.
- **Namespaces:** none (`@typescript-eslint/no-namespace`). Use ES modules only.
- **Modules:** ESM with named exports only, no default exports (`import/no-default-export`; a framework that requires them, such as a Vue SFC, is the exception). Use `import type` for type-only imports (`verbatimModuleSyntax`), the `node:` prefix for built-ins, and explicit `.ts` extensions in relative imports.
- **Erasable syntax only:** `erasableSyntaxOnly: true` in tsconfig. This rules out enums, namespaces, parameter properties and `import =`. The code can then run with Node's built-in type stripping as well as `tsc`.
- **Generics:** use `T` for a single obvious type parameter and descriptive `TName` names otherwise. Constrain with `extends` and let inference supply type arguments where it can. Use `T[]` over `Array<T>` (`@typescript-eslint/array-type`). No `<T>(x as any)` tricks.
- **Optional parameters:** use a default value (`limit = 10`) or a trailing `?`. A function with more than two parameters, or any boolean flag, takes a single options object instead. With `exactOptionalPropertyTypes`, don't write `prop?: T | undefined` unless `undefined` is a meaningful value. Use `??` and `?.`, never `||` for defaults.
- **Classes:** only for state plus behaviour (the error hierarchy, connection or cache wrappers). Use ECMAScript `#private` fields, not the TS `private` keyword. Use `readonly` where possible. No parameter properties and no `public` modifier. Prefer plain functions and modules otherwise.
- **Types:** `interface` for object shapes and `type` for unions and derived types (`consistent-type-definitions`). Use `unknown` plus narrowing, never `any`.
- **General:** `const` by default, never `var`. `async`/`await` over `.then()` chains. Template literals. Strict equality. Early returns over nested `if`/`else`.

The frontend rewrite (Vue 3 + TS) follows the same rules. See the `vue3-migration` skill.

## Procedure per service

1. Add `tsconfig.json`, switch scripts, and rename `bin/start.js` → `src/index.ts`. Keep the folder structure for now; architecture changes come in phase 3.
2. Convert leaf modules first (utilities, models), then routes, then the server/bootstrap. Commit in small steps with tests passing at each one.
3. Replace `require` with `import`, and `module.exports` with named exports. Remove `'use strict'`. Keep the Apache-2.0 license headers.
4. `npx tsc --noEmit`, lint, tests, and a `dev-stack` smoke test.
5. Update `deploy/systemd` `ExecStart` to `/usr/bin/node src/index.ts`, and update CLAUDE.md and `docs/ops/deploy.md`.

## Shared code

Duplicated models, `db`, `bugsnag` and config modules are expected while converting. Convert each copy the same way and note the duplicate. Phase 3 (architecture) extracts them into a shared workspace package. If the user wants to bring that forward, do it before converting the second service, not after the fifth.
