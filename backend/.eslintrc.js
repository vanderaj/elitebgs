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

module.exports = {
  env: {
    commonjs: true,
    es2021: true,
    node: true
  },
  parserOptions: {
    ecmaVersion: 2021
  },
  // Web APIs built into current Node that ESLint 7's node env predates
  globals: { fetch: 'readonly', FormData: 'readonly', AbortSignal: 'readonly', Response: 'readonly' },
  extends: ['eslint:recommended', 'plugin:prettier/recommended'],
  overrides: [
    {
      // Vitest test files are ES modules
      files: ['test/**/*.test.js', '*.mjs'],
      parserOptions: { sourceType: 'module' }
    }
  ]
}
