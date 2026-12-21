---
name: vue3-migration
description: Migrate the Elite BGS frontend from Vue 2 + Vuetify 2 + Vuex + Vue CLI/webpack to Vue 3 + Vuetify 3 + Pinia + Vue Router 4 + Vite, written in TypeScript. Use for any work in frontend/ during the migration, such as converting a component, store module, plugin, route or build config, replacing a Vue 2-only library, or fixing a regression after conversion.
---

# Frontend migration: Vue 2 → Vue 3 (TypeScript)

The frontend is **rewritten in TypeScript as part of this migration**. Every component is touched anyway, so it isn't converted twice.

## Target stack

Vue 3, Vite, TypeScript (strict; 5.9 until `typescript-eslint` and `openapi-typescript` support 7), Vuetify 4 (`vite-plugin-vuetify`; read its upgrade guide in the vuetifyjs/vuetify repo, `packages/docs/src/pages/en/getting-started/upgrade-guide.md`: MD3 typography classes such as `text-headline-large`, CSS layers, smaller breakpoints, default theme `system`), Pinia, Vue Router 4, `@unhead/vue` (replaces `vue-meta`), **Apache ECharts** with `vue-echarts` (replaces Highcharts; decided 2026-12-20), current `highlight.js` with `@highlightjs/vue-plugin` for Vue 3, `@bugsnag/plugin-vue` for Vue 3 (or whatever crash reporter the user settles on), Vitest + `@vue/test-utils` 2, Playwright for e2e.

These are dropped and replaced: `highcharts`, `highcharts-vue`, `vue-rx`/`rxjs` (use composables with `async`/`await`), `vue-numeric` (`Intl.NumberFormat`), `moment` (`Intl`/`date-fns`), `vue-template-compiler`, `vuetify-loader`, `@vue/cli-*`, `babel-*`, `core-js`, `consolidate`, `webpack-bugsnag-plugins` (use the Bugsnag source map CLI in CI, or drop it). The frontend must not depend on any database package (`pg`, `kysely`, `@elitebgs/db`).

## Strategy

Build a **new Vite app in place** (`frontend/`), branch by branch, not a compat-build crawl. `@vue/compat` is only worth it if the user wants the site live in between. Ask before choosing that.

**Done so far (scaffold PR):** the Vue 2 app moved to `frontend/legacy/` as a read-only reference; every page has since been ported and `legacy/` deleted (December 2026: see git history for the old code). The new shell lives in `src/`:
- `layouts/MainLayout.vue` with `components/AppBar.vue` (tick, theme, login/account, admin, about)
- `CookieNotice.vue`, replacing the cookieconsent CDN script
- stores `theme`, `auth` and `ticks`
- `api/client.ts` (openapi-fetch) and `api/auth.ts`
- `plugins/vuetify.ts`, using the old palette with darker toolbar orange for contrast
- `router/index.ts`, where every old route name exists and unported routes show `NotPortedPage.vue`

To port a page:
1. Replace its `page(...)` entry with the real component.
2. Add the Pinia store it needs.
3. Add its tests.

No CDN assets: fonts (`@fontsource/roboto`) and icons (`@mdi/js` via the `mdi-svg` iconset) are bundled.

Order:

1. Scaffold: `vite.config.ts`, `tsconfig`, `src/main.ts`, Vuetify 3 theme (port the light/dark themes from `store/modules/themes.js`), router shell, layout, API client.
2. **Typed API client** generated from the OpenAPI spec (`openapi-typescript` + `openapi-fetch`), so the frontend and backend share types. This replaces the ad-hoc calls in the Vuex modules.
3. Stores: one Pinia store per Vuex module (`auth`, `factions`, `systems`, `stations`, `ticks`, `ingameIds`, `users`, `admin`, `themes`, `tryApi`), using setup-store syntax.
4. Pages, leaf components first, then pages: home, system, faction, station, charts, profile, admin, about/docs.
5. Express static server: replace with nginx serving `dist/` in production (see `deploy-vps`) unless the server does more than static files plus SPA fallback. Check first.

## Charts: Apache ECharts

- Charts move from Highcharts to **Apache ECharts** (Apache-2.0) in this rewrite, not before.
- **One definition per chart:** put each chart's option builder (influence, state, active/pending/recovering, happiness, tick) in a shared, framework-free TypeScript module. The website (via `vue-echarts`) and the backend's `/api/chartgenerator` use the same builders.
- **Server rendering (done):** `backend/src/routes/chart_generator.ts` renders in-process with ECharts SSR and converts to PNG with `@resvg/resvg-js` (PNG by default, `format=svg` for SVG; decided with the user). Images pass `width` to the builders so legends wrap instead of paging.
- **Proof of equal data:** `backend/test/chart-data.test.js` checks the builders against `test/fixtures/charts/legacy-series.json`, the data the old Highcharts generator sent. Keep it passing when a builder changes, or update the fixture only for an intended data change.
- Import only the chart types and components in use (`echarts/core`), to keep the bundle small. Light and dark themes come from the Vuetify theme.

## Per-component recipe

- `<script setup lang="ts">`, `defineProps`/`defineEmits` with types, composables instead of mixins (`src/mixins/*` become `src/composables/*`).
- Vuetify 2→3: check the official upgrade guide for every component used. Common ones: `v-list-item-content` removed, `v-data-table` API changes (`headers` `title`/`key`, `items-per-page`, server-side `v-data-table-server`), slot names (`item.<key>`), `v-model` → `modelValue`, `dense` → `density="compact"`, grid/`v-row` props, `v-app-bar` + `v-navigation-drawer` layout, icons (`mdi-` via `@mdi/js` or the font).
- Vue 3 breaking changes: `v-model` on components, `$listeners` removed, `$set` gone, filters removed (use functions), `v-if`/`v-for` precedence, `emits` declaration, `key` on `<template v-for>`, global API (`app.use`).
- XSS: there should be no `v-html` with API or user data. If it's unavoidable, sanitize with DOMPurify and leave a comment explaining why.
- Accessibility: follow the `accessibility` skill (WCAG 2.2 AA in both themes, text alternatives, names, keyboard, valid HTML).

## Done criteria per page

Typechecks (`vue-tsc --noEmit`), lint clean (`lint` and `lint:html`), the `accessibility` skill's done criteria met in both themes (route added to `e2e/a11y.spec.ts`), a unit test for non-trivial logic, a Playwright spec for the page, visually checked against the old page (same data, same charts), and the docs updated if the page's behaviour or text changed (see `user-docs`).

## Commands (after scaffolding)

```bash
npm run dev            # vite
npm run build          # vue-tsc && vite build
npm run test           # vitest
npx playwright test
```

## Code style

Follow the "One way per construct" and "Formatting" sections of the `typescript` skill: one root Prettier config, one-way constructs (no enums or namespaces, named exports except SFCs, arrow callbacks, options objects). Use `<script setup lang="ts">` for components.
