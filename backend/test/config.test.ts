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

// config.ts validates the environment once at startup, so each case loads it in a fresh process.

import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const backendDir = fileURLToPath(new URL('..', import.meta.url))

// Load config.ts in a fresh process with only the given environment; returns its
// publicUrl, or the error output when validation fails
const loadPublicUrl = (publicUrl: string, nodeEnv = 'production'): string | { error: string } => {
  const env = {
    PATH: process.env.PATH,
    ELITEBGS_SKIP_DOTENV: 'true',
    NODE_ENV: nodeEnv,
    POSTGRES_URL: 'postgres://127.0.0.1:5432/x',
    SESSION_SECRET: 'x'.repeat(32),
    DISCORD_CLIENT_ID: 'id',
    DISCORD_CLIENT_SECRET: 'secret',
    PUBLIC_URL: publicUrl,
  }
  try {
    const script = "const { config } = await import('./src/config.ts'); console.log(config.publicUrl)"
    return execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: backendDir,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch (error) {
    return { error: String((error as { stderr: unknown }).stderr) }
  }
}

/** The error output of a load that failed, or undefined when it succeeded. */
const errorOf = (result: string | { error: string }) => (typeof result === 'string' ? undefined : result.error)

describe('PUBLIC_URL', () => {
  it('takes a scheme and host', () => {
    expect(loadPublicUrl('https://bgs.example.org')).toBe('https://bgs.example.org')
    expect(loadPublicUrl('https://bgs.example.org/')).toBe('https://bgs.example.org')
  })
  it('takes the path the site is served under, without a trailing slash', () => {
    expect(loadPublicUrl('https://example.org/elitebgs')).toBe('https://example.org/elitebgs')
    expect(loadPublicUrl('https://example.org/elitebgs/')).toBe('https://example.org/elitebgs')
  })
  it('refuses a query, fragment, credentials or odd characters, without echoing the value', () => {
    for (const bad of [
      'https://example.org/?a=1',
      'https://example.org/#x',
      'https://user:pw@example.org',
      'https://example.org/a%20b',
    ]) {
      const error = errorOf(loadPublicUrl(bad))
      expect(error).toMatch(/PUBLIC_URL/)
      expect(error).not.toContain(bad)
    }
  })
  it('needs https in production only', () => {
    expect(errorOf(loadPublicUrl('http://example.org'))).toMatch(/https/)
    expect(loadPublicUrl('http://localhost:3010', 'development')).toBe('http://localhost:3010')
  })
})
