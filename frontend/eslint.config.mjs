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

import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import prettier from 'eslint-config-prettier'
import pluginVue from 'eslint-plugin-vue'
import pluginVueA11y from 'eslint-plugin-vuejs-accessibility'
import globals from 'globals'

export default defineConfigWithVueTs(
  // legacy/ is the Vue 2 app, kept only as a reference while pages are ported
  { ignores: ['dist/**', 'legacy/**', 'public/**', 'src/api/schema.d.ts', 'test-results/**', 'playwright-report/**'] },
  pluginVue.configs['flat/recommended'],
  // Alt text, labels, roles and interactive elements in templates (see the accessibility skill)
  pluginVueA11y.configs['flat/recommended'],
  vueTsConfigs.recommendedTypeChecked,
  {
    // The Express server that serves dist/ in production (CommonJS, Node)
    files: ['server.js', 'config.js', 'processVars.js', 'version.js', 'bin/**/*.js', 'server/**/*.js'],
    extends: [vueTsConfigs.disableTypeChecked],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  prettier
)
