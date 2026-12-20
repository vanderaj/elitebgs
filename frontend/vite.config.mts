/*
 * Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { createRequire } from 'node:module'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'
import vuetify, { transformAssetUrls } from 'vite-plugin-vuetify'
import { searchForWorkspaceRoot } from 'vite'

// Fill process.env the way every service does (secrets.env, frontend/.env, the root .env).
// Vite passes only the VUE_APP_* variables to the browser bundle: they are public.
const require = createRequire(import.meta.url)
require('../shared/load-env').loadEnv(fileURLToPath(new URL('.', import.meta.url)))

const backend = 'http://127.0.0.1:3011'

// The path the site is served under, such as /elitebgs/ (default /, the root of a domain).
// nginx serves the build there and proxies <base>api, <base>auth and <base>frontend.
const base = process.env.VUE_APP_BASE_PATH || '/'
if (!/^\/([A-Za-z0-9._~-]+\/)*$/.test(base)) {
  throw new Error(`VUE_APP_BASE_PATH must start and end with /, such as /elitebgs/ (got ${JSON.stringify(base)})`)
}

export default defineConfig({
  base,
  plugins: [vue({ template: { transformAssetUrls } }), vuetify({ autoImport: true })],
  envPrefix: 'VUE_APP_',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Chart data and options, shared with the backend's chart renderer
      '@charts': fileURLToPath(new URL('../shared/charts/index.ts', import.meta.url))
    }
  },
  server: {
    port: 3012,
    strictPort: true,
    // Works on its own at :3012, or behind dev_proxy at :3010; HMR connects to :3012 directly
    proxy: { '/api': backend, '/auth': backend, '/frontend': backend },
    hmr: { clientPort: 3012 },
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), fileURLToPath(new URL('../shared/charts', import.meta.url))] }
  },
  // Pre-bundle Vuetify's overlays together so dialogs and their menus share one z-index stack
  // in dev mode (Vuetify 4 upgrade guide, "Vite: overlay z-index in dev mode")
  optimizeDeps: {
    include: [
      'vuetify/components/VOverlay',
      'vuetify/components/VDialog',
      'vuetify/components/VMenu',
      'vuetify/components/VSelect',
      'vuetify/components/VTooltip'
    ]
  },
  build: {
    sourcemap: false
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', '../shared/charts/**/*.test.ts'],
    server: { deps: { inline: ['vuetify'] } }
  }
})
