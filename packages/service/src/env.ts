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

// Where settings come from. This module has no dependencies, so tool configs (the frontend's
// vite.config.mts, tools/fixtures) can import it on its own as @elitebgs/service/env.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'

/** The repository (or release) root: this file is <root>/packages/service/src/env.ts. */
const ROOT = path.join(import.meta.dirname, '..', '..', '..')

/**
 * Fill process.env from, in order: $CREDENTIALS_DIRECTORY/secrets.env (systemd's
 * LoadCredential), <serviceDir>/.env and the root .env. A variable already set wins over
 * every file, and an earlier file over a later one. ELITEBGS_SKIP_DOTENV=true skips the
 * two .env files (tests use it to run with only the variables they set).
 */
export function loadEnv(serviceDir: string): void {
  const files: string[] = []
  const credentials = process.env.CREDENTIALS_DIRECTORY
  if (credentials) files.push(path.join(credentials, 'secrets.env'))
  if (process.env.ELITEBGS_SKIP_DOTENV !== 'true') files.push(path.join(serviceDir, '.env'), path.join(ROOT, '.env'))
  for (const file of files) {
    if (!existsSync(file)) continue
    for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
      process.env[key] ??= value
    }
  }
}

/** A validation issue, as zod reports it. */
export interface ConfigIssue {
  path: PropertyKey[]
  message: string
}

/** Describe invalid settings by name only: never echo a value, it may be a secret. */
export function formatConfigError(service: string, error: { issues: ConfigIssue[] }): string {
  const lines = error.issues.map((issue) => `  - ${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`)
  return `[${service}] invalid configuration:\n${lines.join('\n')}\nSee .env.example for the expected variables.`
}
