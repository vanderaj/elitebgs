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

'use strict'

const fs = require('fs')
const path = require('path')

/**
 * Load environment files into process.env without overriding variables that are already set.
 *
 * Order (first value found wins):
 *   1. the real process environment (systemd EnvironmentFile=, CI, shell)
 *   2. $CREDENTIALS_DIRECTORY/secrets.env (systemd LoadCredential=secrets.env:...)
 *   3. <serviceDir>/.env (per-service local overrides, development only)
 *   4. <repoRoot>/.env (shared local development settings)
 *
 * Set ELITEBGS_SKIP_DOTENV=true to ignore the .env files (tests, production).
 *
 * @param {string} serviceDir absolute path of the service package directory
 */
function loadEnv(serviceDir) {
  const files = []
  if (process.env.CREDENTIALS_DIRECTORY) {
    files.push(path.join(process.env.CREDENTIALS_DIRECTORY, 'secrets.env'))
  }
  if (process.env.ELITEBGS_SKIP_DOTENV !== 'true') {
    files.push(path.join(serviceDir, '.env'), path.join(__dirname, '..', '.env'))
  }
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    const parsed = require('util').parseEnv(fs.readFileSync(file, 'utf8'))
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] === undefined) process.env[key] = value
    }
  }
}

/**
 * Format zod issues without echoing any values (they may be secrets).
 *
 * @param {string} service service name for the message
 * @param {{ issues: Array<{ path: Array<string|number>, message: string }> }} error zod error
 * @returns {string}
 */
function formatConfigError(service, error) {
  const lines = error.issues.map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
  return `[${service}] invalid configuration:\n${lines.join('\n')}\nSee .env.example for the expected variables.`
}

module.exports = { loadEnv, formatConfigError }
