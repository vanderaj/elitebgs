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

// The backend as a process: it stops cleanly on SIGTERM, and doesn't start without its database.

import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startApp, stopApp } from './helpers/app.ts'

// A test that fails or times out mustn't leave its service running (with no one reading its output)
const running = new Set<ChildProcess>()
afterEach(() => {
  for (const child of running) child.kill('SIGKILL')
  running.clear()
})

const serviceDir = path.join(import.meta.dirname, '..')

/** Run the backend with the test settings plus `env`; `onOutput` sees all output so far. */
function runBackend(
  env: Record<string, string>,
  onOutput: (output: string, stop: () => void) => void = () => undefined,
) {
  const child = spawn(process.execPath, ['src/index.ts'], {
    cwd: serviceDir,
    env: {
      ...process.env,
      LOG_LEVEL: 'info',
      NODE_ENV: 'production',
      PORT: '0',
      POSTGRES_SCHEMA: 'test_backend',
      PUBLIC_URL: 'https://bgs.example.test',
      SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
      DISCORD_CLIENT_ID: 'test-client-id',
      DISCORD_CLIENT_SECRET: 'test-client-secret',
      REDIS_ENABLED: 'false',
      BUGSNAG_ENABLED: 'false',
      GUILD_BOT_ENABLED: 'false',
      ...env,
    },
  })
  running.add(child)
  child.on('exit', () => running.delete(child))
  let output = ''
  const collect = (chunk: Buffer) => {
    output += chunk.toString()
    onOutput(output, () => child.kill('SIGTERM'))
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    child.on('exit', (code) => {
      resolve({ code, output })
    })
  })
}

describe('the backend process', () => {
  it('answers, then exits 0 on SIGTERM', async () => {
    // A migrated test schema with the fixtures (the helper's own app is closed again)
    await startApp()
    await stopApp()
    let health: number | undefined
    const result = await runBackend({}, (output, stop) => {
      const port = /Listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1]
      if (port && health === undefined && output.includes('started')) {
        health = 0
        void fetch(`http://127.0.0.1:${port}/health`).then((res) => {
          health = res.status
          stop()
        })
      }
    })
    expect(health).toBe(200)
    expect(result.output).toContain('SIGTERM: shutting down')
    expect(result.output).toContain('shut down cleanly')
    expect(result.code).toBe(0)
  })

  it('exits 1 without listening when PostgreSQL is unreachable', async () => {
    // Nothing listens on port 1
    const result = await runBackend({ POSTGRES_URL: 'postgres://127.0.0.1:1/elite_bgs', ELITEBGS_SKIP_DOTENV: 'true' })
    expect(result.output).toContain('start-up failed')
    expect(result.output).not.toContain('Listening on')
    expect(result.code).toBe(1)
  })
})
