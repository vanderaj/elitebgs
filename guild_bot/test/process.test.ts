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

// The service as a process: it doesn't start, or log in to Discord, without its database.

import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

// A test that fails or times out mustn't leave its service running (with no one reading its output)
const running = new Set<ChildProcess>()
afterEach(() => {
  for (const child of running) child.kill('SIGKILL')
  running.clear()
})

describe('the guild_bot process', () => {
  it('exits 1 without logging in or listening when PostgreSQL is unreachable', async () => {
    const child = spawn(process.execPath, ['src/index.ts'], {
      cwd: path.join(import.meta.dirname, '..'),
      env: {
        PATH: process.env.PATH,
        ELITEBGS_SKIP_DOTENV: 'true',
        PORT: '0',
        // Nothing listens on port 1
        POSTGRES_URL: 'postgres://127.0.0.1:1/elite_bgs',
        GUILD_BOT_SECRET: 'x'.repeat(32),
        DISCORD_BOT_TOKEN: 'not-used-the-test-never-logs-in',
      },
    })
    running.add(child)
    child.on('exit', () => running.delete(child))
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve))
    expect(output).toContain('start-up failed')
    expect(output).not.toContain('Listening on')
    expect(output).not.toContain('ready as')
    expect(code).toBe(1)
  })
})
