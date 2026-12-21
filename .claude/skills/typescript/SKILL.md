---
name: typescript
description: How Elite BGS writes TypeScript in the Node services, packages/db, the tools and the frontend - tsconfig and ESLint settings, the one-way-per-construct style, typing boundaries (config, HTTP, database rows, EDDN messages), satisfies over as, discriminated unions, exhaustive switches, branded ids, using, and converting a remaining JavaScript file. Use when writing or reviewing any TypeScript, changing tsconfig or the ESLint configs, typing database rows or module boundaries, upgrading TypeScript, or when asked about TypeScript style.
---

# TypeScript in Elite BGS

Phase 2 converted every service, `packages/db` and `tools/mongo-to-postgres` to strict TypeScript; the frontend was rewritten in it. This skill is how new and changed code stays that way. Module layout and boundaries between services are in the `node-architecture` skill.

## Setup

- **ESM**, `module`/`moduleResolution: "NodeNext"`, strict with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `verbatimModuleSyntax` and `erasableSyntaxOnly`. All of it lives in the root `tsconfig.base.json`; each package's `tsconfig.json` extends it.
- **No build step:** Node 26 runs the `.ts` sources by stripping types (`node src/index.ts`, `node --watch` in dev, `ExecStart=/usr/bin/node src/index.ts` in systemd). `tsc` only type-checks (`noEmit`, `npm run typecheck`). No `dist/`, `tsx`, `ts-node` or `nodemon`; TypeScript and `@types/*` are devDependencies.
- Relative imports carry the **`.ts`** extension (`allowImportingTsExtensions`). JSON is imported with `with { type: 'json' }` (each service's version comes from its `package.json` this way).
- **ESLint:** the services share `eslint.config.base.mjs` (`typescriptService({ js, prettier, globals, tseslint, tsconfigRootDir })`, typescript-eslint `strictTypeChecked` + `stylisticTypeChecked` plus the house rules); each package passes its own plugin instances. The frontend's `eslint.config.mjs` uses `@vue/eslint-config-typescript` and repeats the two type rules below. **Prettier** runs separately from one root `prettier.config.mjs`.
- **TypeScript stays 5.9** until `typescript-eslint` (peer `<6.1`) and `openapi-typescript` (peer `^5`) accept a newer major. Check both before upgrading; TypeScript 7 (the native compiler) also needs `vue-tsc` support.

## Typing boundaries

Every value from outside is checked at the boundary and typed from one source, never written twice:

- **Config:** inferred from each service's zod schema in `config.ts` (see `secrets-config`).
- **HTTP:** the OpenAPI spec is the source. The backend validates query strings against it; the frontend's client types are generated from it (`npm run api:generate`). See `openapi`.
- **Database:** the Kysely table interfaces in `packages/db/src/schema.ts`. Data modules derive their row and record types from them (`Selectable<...>`); a nullable column stays optional in what they return. Rows copied from MongoDB can hold nulls the listener never writes, so a record type read back must allow them (`StoredStationHistoryEntry` in the listener).
- **EDDN messages:** zod schemas for the fields the listener reads (`eddn_listener/src/eddn/messages.ts`), validated before use.
- `unknown` plus narrowing (a zod parse or a type predicate that really checks), never `any`. `// @ts-expect-error` only with a reason.

## One way per construct

Lint enforces these where it can, so they don't depend on review.

- **Functions:** `function` declarations for top-level and exported named functions; arrow functions for callbacks, closures and inline handlers. No `function` expressions, no `.bind(this)`. (`func-style`, `prefer-arrow-callback`; the frontend also rejects any top-level arrow function, exported or not, with a `no-restricted-syntax` selector, which covers `<script setup>` handlers)
- **Closures:** arrows capturing `const` bindings. `for...of` over index loops. No IIFEs.
- **Enums:** none. An `as const` object with its union derived from it (`type State = (typeof State)[keyof typeof State]`), or a plain string-literal union. Enum-like game values come from FDevIDs this way. (`no-restricted-syntax`)
- **Namespaces:** none. ES modules only.
- **Modules:** named exports only (tool config files and Vue SFCs excepted), `import type` for types, the `node:` prefix for built-ins.
- **Generics:** `T` for one obvious parameter, `TName` otherwise; constrain with `extends`, let inference supply arguments; `T[]` over `Array<T>`. Use `NoInfer<T>` when a parameter must not widen an inferred type.
- **Optional parameters:** a default value or a trailing `?`. More than two parameters, or any boolean flag, means one options object. With `exactOptionalPropertyTypes`, write `prop?: T | undefined` only when `undefined` means something. `??` and `?.`, never `||` for defaults (where `||` deliberately treats `''` or `0` as missing, name a helper that says so).
- **Classes:** only for state plus behaviour (errors, connection or cache wrappers). `#private` fields, `readonly` where possible, no parameter properties, no `public`.
- **Types:** `interface` for object shapes, `type` for unions and derived types.
- **General:** `const`, `async`/`await`, template literals, strict equality, early returns.

### `satisfies`, not `as`

Check an object literal against a type with `satisfies T` (or a typed variable), never `{ ... } as T`: `as` silences the compiler, `satisfies` checks every property and keeps the narrower type. Lint: `@typescript-eslint/consistent-type-assertions` with `objectLiteralTypeAssertions: 'never'`. When turning this on found casts in the listener, they were hiding a real gap: its `withoutNulls` helper made every column optional, so required record fields went unchecked.

`as` is left for what the compiler can't know: `JSON.parse` results, `Object.fromEntries`, and an accumulator a loop has filled completely. Each one carries a comment saying why it holds. A test that passes a deliberately incomplete value says so: `const system: Partial<System> = {}` then `system as System`.

### Discriminated unions for states

When a value is one of several shapes, give each a literal tag instead of a bag of optional fields:

```ts
type Lookup = { status: 'found'; faction: FactionRecord } | { status: 'missing' } | { status: 'ambiguous'; names: string[] }
```

Optional fields allow impossible combinations (both a faction and a list of names); a tagged union makes each case explicit and lets the compiler check them all. Use the tag `status`, `kind` or `type`, whichever reads naturally, consistently within a module.

### Exhaustive switches

A `switch` over a union handles every member or has a `default`. Lint: `@typescript-eslint/switch-exhaustiveness-check` (`considerDefaultExhaustiveForUnions`), on in the services and the frontend. Then adding a member to a union (a new faction state, a new message kind) fails the lint wherever it isn't handled. Where a `default` exists only to catch the impossible, make it fail loudly:

```ts
default: {
  const unexpected: never = kind
  throw new Error(`Unhandled kind: ${String(unexpected)}`)
}
```

### `using` for cleanup

For something that must be released however the block exits (a pool client, a temporary directory, a child process), give it a `[Symbol.dispose]()` or `[Symbol.asyncDispose]()` method and declare it with `using` / `await using` instead of `try`/`finally`. Node 26 runs it natively and `tsc` accepts it with the shared settings.

### Branded ids

All record ids are 24-hex strings, so `@elitebgs/db` brands them: `FactionId`, `SystemId`, `StationId` and `UserId` (`Brand<string, 'FactionId'>` in `schema.ts`). The Kysely tables, the jsonb shapes, the listener's records and the data modules' parameters all use them, so a faction id passed where a system id belongs is a compile error. History, tick and config row ids stay plain strings: nothing passes them between records.

- A branded id comes from its column (a select returns it) or from `toId<FactionId>(text)`, which checks the 24-hex form, lowercases it and returns null when it can't name a record. That is the only way a request's text becomes an id; the backend's `validIds<TId>()` uses it for id filters.
- Never `as FactionId` in service code. A test may brand a literal fixture id with `as`, with a comment.
- A function taking an id names its kind (`systemId: SystemId`), and one taking any monitored item's id uses the union (`FactionId | SystemId`).

## Tests

- Vitest. Modules that read config on import are loaded with `await import()` after the test sets the environment; `import type * as X from '../src/x.ts'` gives their types.
- supertest types bodies as `any`, so the backend's `eslint.config.mjs` turns the `no-unsafe-*` rules off for `test/**` only.
- `strictTypeChecked` forbids `x!` for a possibly-missing item: tests use a `first()` helper that throws.
- Renaming a test file makes Vitest write a new snapshot file: `git mv` the old `.snap` instead.

## Converting a remaining JavaScript file

`tools/fixtures` and `tools/eddn-capture` are still JavaScript (they load the TypeScript packages with `await import()`). To convert one: rename to `.ts`, add a `tsconfig.json` extending the base and an `eslint.config.mjs` using `typescriptService`, replace `require`/`module.exports` with imports and named exports, add the `.ts` extensions, keep the licence header, and run lint, `tsc` and its tests. A CommonJS dependency that sets `module.exports.default` (Bugsnag) is imported as `import BugsnagModule from '@bugsnag/js'; const Bugsnag = BugsnagModule.default`.

## Formatting

One Prettier 3 config at the root and one `.editorconfig`: 2-space indent, no semicolons, single quotes, `printWidth` 120, LF, `trailingComma: "all"`. The repo-wide reformat commit is in `.git-blame-ignore-revs`. Prettier on a whole directory also reformats fixture JSON: keep `test/fixtures/` in that package's `.prettierignore`.
