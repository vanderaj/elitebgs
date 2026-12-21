---
name: vue-frontend
description: How the Elite BGS website (frontend/) is built and how to change it - Vue 3.5 with script setup and strict TypeScript, Vuetify 4, Pinia setup stores, Vue Router 5, @unhead/vue, ECharts, the typed OpenAPI client, Vitest and Playwright - with the house patterns for pages, data loading, search state in the URL, stores, composables, charts and tests, and where the vendored vuejs-ai skills apply or don't. Use for any work in frontend/ or shared/charts (a new page, component, composable, store, route, chart or frontend test, a Vue/Vuetify/Pinia/Router upgrade) and when reviewing frontend code.
---

# The Elite BGS website (Vue 3)

The Vue 2 site was rewritten in Vue 3 and TypeScript, and every old page was ported. This skill covers how the site is built now and how new code fits in. Accessibility rules (WCAG 2.2 AA, both themes) are in `accessibility`. The TypeScript style is in `typescript`. End-user page text is in `user-docs`.

## Stack

- Vue 3.5, using `<script setup lang="ts">` everywhere. No Options API, mixins or JSX.
- Vuetify 4, with components auto-imported by `vite-plugin-vuetify`. The theme and its roles are in `src/plugins/vuetify.ts`.
- Pinia, with setup stores only.
- Vue Router 5.
- `@unhead/vue` for page titles (`useHead({ title: () => ... })`).
- Charts: Apache ECharts through `vue-echarts`. The data and options come from `shared/charts` (`@charts`), and the backend renders the same builders server-side.
- The API client is `openapi-fetch`, typed from `src/api/schema.d.ts`. That file is generated from the OpenAPI bundle (`npm run api:generate`): never edit it, and don't let Prettier touch it.
- Tests: Vitest with happy-dom, `@vue/test-utils` 2 and `@pinia/testing`. End-to-end runs in Playwright with axe (`e2e/a11y.spec.ts`).
- Build: Vite 8, and `vue-tsc` for type checks. In production there is no Node server: nginx serves `dist/`.

## Layout (`frontend/src`)

| Folder | Holds |
|---|---|
| `api/` | Every backend call: `client.ts` (typed client, `nameSearch`, `docsOf`), `entities.ts` (fetchers for systems, factions, stations and history), `auth.ts` (`/auth/*`), `admin.ts`, and `base.ts` (`sitePath()`; never write a bare `/api`) |
| `pages/` | One component per route. Each composes features and sets the title |
| `components/bgs/`, `account/`, `charts/`, `legal/` | Feature components |
| `composables/` | Stateful reusable logic: `useEntity`, `useLatestRequest`, `useDebounce` |
| `stores/` | App-wide state only: `auth`, `theme`, `ticks`, `gameNames` |
| `utils/` | Pure functions (formatting, presence rows, trends, state categories, external links), each with a `*.test.ts` beside it |
| `fields.ts`, `glossary.ts` | Every data field's label and short description, with a link (`guide`) to the Guide's entry for its term in `glossary.ts`, which the Guide's "BGS terms" section renders |
| `plugins/` | Vuetify (theme roles and contrast tests) and Bugsnag (loaded only when enabled) |

## House patterns

- **Pages** take route params as props (`props: true` in `router/index.ts`). They destructure them (`const { systemId } = defineProps<...>()`) and pass `() => systemId` to `useEntity(id, fetcher)`, which reloads whenever the id changes: a link from one detail page to another reuses the component, so `onMounted` alone would show stale data. Every route except home is lazy (`() => import(...)`).
- **Loading state:** each async view has `loading`, `failed` and empty states, with the text in a live region (`role="status"`). When a request can be overtaken (by typing, paging or a changed id), use `useLatestRequest()`: `const signal = requests.start()` aborts the previous request; pass `{ signal }` to the fetcher (every fetcher in `src/api` takes an options object with one) and drop the answer when `signal.aborted` is set after the await. Debounce a search box with `useDebounce(300)`. Both clean up when the component or store goes away. Don't write request counters or bare `setTimeout`s.
- **Field help:** every field label and column header shows its field's help (`FieldHelp`, a toggletip: tap, click or Enter opens it, Escape or a click elsewhere closes it). `DetailList` adds it to each label. A table gives each header a `field` and renders `ColumnHeader` in a `header.<key>` slot (`<template v-for="h in headers" #[\`header.${h.key}\`]="{ column, getSortIcon }">`), plus `ColumnsHelp` above it: below the `sm` breakpoint (`useTableDisplay`) Vuetify shows rows as cards with no header row, so one "About these columns" button explains them all there. A new field goes in `fields.ts`, never as a bare string title; give it a `guide` term when the Guide has more to say. The help button stops its click and Enter (so a sortable header doesn't sort) but not Escape.
- **Search and paging live in the URL** (`SearchList`: `route.query.q`, `page`, and `router.replace`), so back, refresh and shared links all work. Keep ephemeral filters there too, not in a store.
- **The in-game names** are loaded by `MainLayout` on every route change (a no-op once loaded); pages only call `names.name(...)`.
- **Stores** hold only state that crosses pages: the logged-in user, the theme, the latest tick and the in-game names. A page's own data stays in the page or a composable. In a component, read store values through the store (`ticks.overdue`), or use `storeToRefs` before destructuring.
- **Logic goes in `utils/`** as pure, tested functions. Components stay thin: they bind data, handle events and lay things out.
- **Heavy components load on demand:** charts use `defineAsyncComponent`, so ECharts stays out of the main bundle.
- **Theme colours** come only from theme roles (`rgb(var(--v-theme-...))`, or `color="state-conflict"`). Never use raw colours. New roles need contrast tests in `vuetify.test.ts`.
- **Player-supplied names** (factions, systems, stations, users) are always rendered with interpolation. There is no `v-html` in the site, so keep it that way.
- **Cleanup:** timers, intervals and listeners are cleared in `onBeforeUnmount`/`onUnmounted` or `onScopeDispose` (as the two composables do).
- **Vue 3.5 APIs:** props are destructured from type-only `defineProps`, with defaults written in the destructure (no `withDefaults`); pass a destructured prop to a watcher or composable as a getter (`() => id`). Use `useTemplateRef`, `defineModel` for `v-model` contracts, `defineSlots` for slots, `useId()` for label and `aria-*` ids, type-literal `defineEmits`, and `MaybeRefOrGetter` plus `toValue` for composable inputs (see `create-adaptable-composable`).
- **Functions:** top-level functions, in `.ts` files and in `<script setup>` (handlers included), are `function` declarations; arrows are for callbacks and closures (`typescript`).
- **Lint enforces most of this:** `eslint.config.mjs` adds, beyond `flat/recommended`: function declarations at top level, props destructuring, block order, macro order, type-based props and emits, explicit slots, no unused props, refs or emits, `useTemplateRef`, typed refs, and button `type`s. Fix the code rather than disabling a rule; the one disable in the site (`HistoryCharts`' one-off read of `initialDays`) says why.

## Stores, routes and tests

- **Pinia:** setup stores (`defineStore('name', () => { ... })`) that return every piece of state. Call `useXStore()` inside setup, a guard or a function, never at module top level (Pinia may not be installed yet). Destructure state with `storeToRefs`; actions can be destructured as they are. Client-side role checks (`auth.isAdmin`) only shape the UI: the backend checks every request.
- **Typed routes:** `router/index.ts` derives Vue Router's `RouteNamedMap` from the `pages` table (`definePages` keeps names and paths literal; params come from the path). A link, `router.push` or `useRoute('name')` with an unknown name or the wrong params fails `vue-tsc`, templates included. Leaving params out isn't caught (Vue Router allows it, to reuse the current params). Add a page to `pages`, not to `routes`. A helper that builds a location returns `RouteLocationRaw`, so its name is checked instead of widening to `string`. `routes.test.ts` holds `@ts-expect-error` checks that fail if the typing ever falls back to strings. File-based routing (`vue-router/vite`) was considered and not adopted: for 20 routes it would mean restructuring `pages/` and committing a generated file, for the same checks.
- **Router:** a component that a route reuses (detail pages) gets no new lifecycle when params change. Watch the prop or param (`useEntity` does) instead of loading in `onMounted`. Guards return a value (`false`, a location, or nothing) rather than calling `next()`. Never fail open on an auth check. `include` on `<KeepAlive>` matches component names, and a keyed `<KeepAlive>` needs `max`. The site uses no `<KeepAlive>` today: search state is in the URL, so going back rebuilds the page.
- **Tests:** test what the user sees and does, finding elements by role and accessible name rather than by class or `data-testid`. Mount with Vuetify and `createTestingPinia` (see the existing `*.test.ts`). `await` each `trigger`/`setValue`, and use `flushPromises()` for fetches. Use `vi.useFakeTimers()` with `advanceTimersByTime` for debounces (`flushPromises` doesn't move timers). For a composable that uses lifecycle hooks or `inject`, mount a small host component, and provide before mounting. Vuetify overlays (dialogs, menus) render in `.v-overlay-container` under `document.body`, not inside the wrapper.

## Vendored vuejs-ai skills

Two skills from [vuejs-ai/skills](https://github.com/vuejs-ai/skills) (MIT) are vendored unchanged. `SOURCE.md` in each folder gives the commit; don't edit them.

| Skill | Load it when |
|---|---|
| `vue-best-practices` | Writing or reviewing any component or composable. Its four core references (reactivity, sfc, component-data-flow, composables) are sound; read them |
| `create-adaptable-composable` | Writing a composable that takes values, refs or getters (`MaybeRefOrGetter` plus `toValue`/`toRef`) |

The same repository's `vue-debug-guides`, `vue-pinia-best-practices`, `vue-router-best-practices` and `vue-testing-best-practices` were read in full at that commit and **not vendored**. Dozens of their examples were wrong, and some would be harmful to copy:
- APIs that don't exist (a route `loader:` option, a router "view transitions" option).
- Auth guards that let users through when the check times out.
- Vitest 3-era configuration.
- Syntax errors.
- Claims such as "`useTemplateRef` doesn't work with `v-for`" (it returns an array).

Their sound advice is in the section above. Check a newer commit before vendoring any of them.

Where `vue-best-practices` disagrees with this project, this project wins:

- **Block order is `<template>`, `<script setup>`, `<style scoped>`.** All 41 SFCs use this order, so don't reorder files to script-first. Each SFC starts with the licence header comment; a component whose purpose isn't obvious from its name follows it with a short comment saying what it is.
- **Component tags are kebab-case** (`<login-dialog>`, `<v-btn>`), matching Vuetify's documentation. Don't convert them to PascalCase.
- **`ref` versus `shallowRef`:** use `shallowRef` for API results and large lists that are replaced whole (as `useEntity` and `SearchList` do). `ref` for a primitive is fine. Ignore "always `shallowRef` for primitives" and don't churn existing code over it.
- **Client-only SPA:** skip everything about SSR, hydration, Nuxt and cross-request state (`component-async.md` is mostly about hydration, as are parts of `state-management.md` and `directives.md`). Tailwind, JSX and the Options API don't apply either (the skills it mentions for those aren't vendored).
- **Shared state is a Pinia store**, not a module-level `reactive` singleton composable, despite `state-management.md`.
- **Build UI from Vuetify components:**
  - Use `v-dialog` and `v-menu`, not hand-built Teleport modals (`component-teleport.md`).
  - Use `v-virtual-scroll` or `v-data-table-virtual` before third-party virtual lists (`perf-virtualize-large-lists.md`).
  - Keep list rows as Vuetify components unless profiling shows they are the bottleneck (`perf-avoid-component-abstraction-in-lists.md`).
  - Check each element has an accessible name and keyboard support (`accessibility`). Use a button or a link, never a click handler on a `<div>` or `<li>`.
- **Motion:** the animation and transition references never mention `prefers-reduced-motion`. `styles/main.css` shortens CSS transitions under it, and the charts turn animation off, so any new script-driven motion must check it too.
- **Never `v-html` with fetched content.** `perf-v-once-v-memo-directives.md` shows `v-html` of fetched HTML as a good pattern; it isn't.
- **Known errors in its optional references:**
  - `directives.md` types global directives through `ComponentCustomProperties`. Use `GlobalDirectives`, and use a `WeakMap` rather than expando properties on `el`.
  - `updated-hook-performance.md`'s "good" example mutates state in `updated`.
  - `component-keep-alive.md` keys by `fullPath` without `max`.
  - `plugins.md` uses a string provide key. Use `InjectionKey`.
  - `component-suspense.md`: `<Suspense>` is still experimental, so don't build on it.
- **Tests use happy-dom, not jsdom.** Vitest 5 quirk: a mock reset with `mockReset` that later rejects fails the test even when the rejection is caught, so use plain stubs from `vi.hoisted`.
- **Style:** named exports only (SFCs excepted), no enums, and the rest of `typescript`. Where its examples use plain JavaScript or runtime `defineProps({ ... })`, write the type-only form.

## Charts

- Each chart's data and options come from a builder in `shared/charts/` (dependency-free TypeScript with `.ts` import extensions). The site draws it with `BgsChart.vue` (SVG renderer, `role="img"` plus a label). `/api/chartgenerator` renders the same builder with ECharts SSR, and `backend/test/chart-data.test.ts` pins the series.
- Import only the chart types and components in use (`echarts/core` plus `use([...])`).
- Every chart has a data table as its text alternative, and turns animation off under `prefers-reduced-motion`.

## Done criteria for a change

Run these with `-w frontend` from the root, or inside `frontend/`:

- `npm run typecheck`, `npm run lint`, `npm run lint:html` and `npm run format:check` (Prettier only on the files you changed).
- A unit test for any non-trivial logic (`utils/` first) and a component test for behaviour.
- A new route needs an entry in `e2e/a11y.spec.ts`. Run `npm run test:a11y` for both themes.
- `npm run api:generate` after an OpenAPI change (CI checks the generated file is fresh).
- Update the About, Guide and API pages and the README if user-visible behaviour changed (`user-docs`).
- Check it in the running dev stack (`dev-stack`), on a narrow screen as well as a wide one.

```bash
npm run dev -w frontend         # Vite on :3012 (or dev_proxy on :3010)
npm test -w frontend            # Vitest
npm run build -w frontend       # vue-tsc + vite build
npm run test:a11y -w frontend   # Playwright + axe, every route, both themes
```
