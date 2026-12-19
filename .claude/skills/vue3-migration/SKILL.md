---
name: vue3-migration
description: Migrate the Elite BGS frontend from Vue 2 + Vuetify 2 + Vuex + Vue CLI/webpack to Vue 3 + Vuetify 3 + Pinia + Vue Router 4 + Vite, written in TypeScript. Use for any work in frontend/ during the migration, such as converting a component, store module, plugin, route or build config, replacing a Vue 2-only library, or fixing a regression after conversion.
---

# Frontend migration: Vue 2 → Vue 3 (TypeScript)

The frontend is **rewritten in TypeScript as part of this migration**. Every component is touched anyway, so it isn't converted twice.

## Target stack

Vue 3, Vite, TypeScript (strict), Vuetify 3 (`vite-plugin-vuetify`), Pinia, Vue Router 4, `@unhead/vue` (replaces `vue-meta`), current Highcharts with `highcharts-vue` 2+ (or a thin wrapper of our own), current `highlight.js` with `@highlightjs/vue-plugin` for Vue 3, `@bugsnag/plugin-vue` for Vue 3 (or whatever crash reporter the user settles on), Vitest + `@vue/test-utils` 2, Playwright for e2e.

These are dropped and replaced: `vue-rx`/`rxjs` (use composables with `async`/`await`), `vue-numeric` (`Intl.NumberFormat`), `moment` (`Intl`/`date-fns`), `vue-template-compiler`, `vuetify-loader`, `@vue/cli-*`, `babel-*`, `core-js`, `consolidate`, `webpack-bugsnag-plugins` (use the Bugsnag source map CLI in CI, or drop it). The frontend must not depend on `mongoose`.

## Strategy

Build a **new Vite app in place** (`frontend/`), branch by branch, not a compat-build crawl. `@vue/compat` is only worth it if the user wants the site live in between. Ask before choosing that.

Order:

1. Scaffold: `vite.config.ts`, `tsconfig`, `src/main.ts`, Vuetify 3 theme (port the light/dark themes from `store/modules/themes.js`), router shell, layout, API client.
2. **Typed API client** generated from the OpenAPI spec (`openapi-typescript` + `openapi-fetch`), so the frontend and backend share types. This replaces the ad-hoc calls in the Vuex modules.
3. Stores: one Pinia store per Vuex module (`auth`, `factions`, `systems`, `stations`, `ticks`, `ingameIds`, `users`, `admin`, `themes`, `tryApi`), using setup-store syntax.
4. Pages, leaf components first, then pages: home, system, faction, station, charts, profile, admin, about/docs.
5. Express static server: replace with nginx serving `dist/` in production (see `deploy-vps`) unless the server does more than static files plus SPA fallback. Check first.

## Per-component recipe

- `<script setup lang="ts">`, `defineProps`/`defineEmits` with types, composables instead of mixins (`src/mixins/*` become `src/composables/*`).
- Vuetify 2→3: check the official upgrade guide for every component used. Common ones: `v-list-item-content` removed, `v-data-table` API changes (`headers` `title`/`key`, `items-per-page`, server-side `v-data-table-server`), slot names (`item.<key>`), `v-model` → `modelValue`, `dense` → `density="compact"`, grid/`v-row` props, `v-app-bar` + `v-navigation-drawer` layout, icons (`mdi-` via `@mdi/js` or the font).
- Vue 3 breaking changes: `v-model` on components, `$listeners` removed, `$set` gone, filters removed (use functions), `v-if`/`v-for` precedence, `emits` declaration, `key` on `<template v-for>`, global API (`app.use`).
- XSS: there should be no `v-html` with API or user data. If it's unavoidable, sanitize with DOMPurify and leave a comment explaining why. Highcharts options built on the server must arrive as JSON, never as code to evaluate (the backend currently uses `un-eval`. Coordinate with the backend change).
- Accessibility: real buttons and links, labels on inputs, colour contrast in both themes.

## Done criteria per page

Typechecks (`vue-tsc --noEmit`), lint clean, a unit test for non-trivial logic, a Playwright spec for the page, visually checked against the old page (same data, same charts), and the docs updated if the page's behaviour or text changed (see `user-docs`).

## Commands (after scaffolding)

```bash
npm run dev            # vite
npm run build          # vue-tsc && vite build
npm run test           # vitest
npx playwright test
```
