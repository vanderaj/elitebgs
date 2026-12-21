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

// The ESLint rules shared by the TypeScript Node services. The packages are separate npm
// packages, so each passes in its own copies of the plugins:
//
//   import js from '@eslint/js'
//   import prettier from 'eslint-config-prettier'
//   import globals from 'globals'
//   import tseslint from 'typescript-eslint'
//   import { typescriptService } from '../eslint.config.base.mjs'
//   export default typescriptService({ js, prettier, globals, tseslint, tsconfigRootDir: import.meta.dirname })
//
// The construct rules follow the typescript skill: one way to write each thing.

/**
 * @param {{ js: any, prettier: any, globals: any, tseslint: any, tsconfigRootDir: string, ignores?: string[] }} options
 */
export function typescriptService({ js, prettier, globals, tseslint, tsconfigRootDir, ignores = [] }) {
  return tseslint.config(
    { ignores: ['node_modules/', 'coverage/', ...ignores] },
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: {
        globals: { ...globals.node },
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        // Functions: declarations for named ones (exported ones always), arrows for callbacks
        'func-style': [
          'error',
          'declaration',
          { allowArrowFunctions: true, overrides: { namedExports: 'declaration' } },
        ],
        'prefer-arrow-callback': 'error',
        // General
        'no-var': 'error',
        'prefer-const': 'error',
        eqeqeq: ['error', 'always'],
        'prefer-template': 'error',
        'object-shorthand': 'error',
        // Types and modules
        '@typescript-eslint/array-type': ['error', { default: 'array' }],
        '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-import-type-side-effects': 'error',
        // A leading underscore marks a parameter a signature requires but the body doesn't use
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
        // Every member of a union handled in a switch, or an explicit default
        '@typescript-eslint/switch-exhaustiveness-check': [
          'error',
          { considerDefaultExhaustiveForUnions: true, requireDefaultForNonUnion: false },
        ],
        // Check an object literal's type with `satisfies T`, not `as T`
        '@typescript-eslint/consistent-type-assertions': [
          'error',
          { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' },
        ],
        'no-restricted-syntax': [
          'error',
          { selector: 'ExportDefaultDeclaration', message: 'Use named exports.' },
          { selector: 'TSEnumDeclaration', message: 'Use an `as const` object or a string-literal union.' },
          { selector: 'TSParameterProperty', message: 'Declare the field in the class body.' },
          { selector: "[accessibility='private']", message: 'Use an ECMAScript #private field.' },
          { selector: "[accessibility='public']", message: 'Members are public by default.' },
          {
            // Class and object methods are function expressions in the syntax tree: allow those
            selector:
              ":not(MethodDefinition, Property[method=true], Property[kind='get'], Property[kind='set']) > FunctionExpression",
            message: 'Use a function declaration or an arrow function.',
          },
        ],
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                regex: '^(fs|path|http|https|url|util|crypto|os|child_process|events|stream)(/.*)?$',
                message: 'Use the node: prefix.',
              },
            ],
          },
        ],
      },
    },
    {
      // Tool configuration files must default-export
      files: ['*.config.ts', '*.config.mjs', 'eslint.config.mjs'],
      rules: { 'no-restricted-syntax': 'off' },
    },
    {
      files: ['**/*.mjs'],
      ...tseslint.configs.disableTypeChecked,
    },
    prettier,
  )
}
