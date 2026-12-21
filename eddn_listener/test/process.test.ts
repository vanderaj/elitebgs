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

// The service as a process: on SIGTERM it finishes the messages it has received before it
// exits, and it doesn't start without its database.

import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { deflateSync } from 'node:zlib'

import { databaseSettings, openDatabase, postgresEnv } from '@elitebgs/db'
import { freshSchema } from '@elitebgs/db/testing'
import { loadEnv } from '@elitebgs/service/env'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Publisher } from 'zeromq'
import { z } from 'zod'

// A test that fails or times out mustn't leave its service running (with no one reading its output)
const running = new Set<ChildProcess>()
afterEach(() => {
  for (const child of running) child.kill('SIGKILL')
  running.clear()
})

const TEST_SCHEMA = 'test_eddn_listener'
const serviceDir = path.join(import.meta.dirname, '..')
const sample = path.join(serviceDir, '..', 'test', 'fixtures', 'eddn', 'bgs-sample.ndjson')

let publisher: Publisher
let relay: string
let settings: ReturnType<typeof databaseSettings> & { schema: string }

/** The first FSDJump with factions in the EDDN sample, stamped as just received. */
function freshJump(): { envelope: Record<string, unknown>; system: string } {
  for (const line of readFileSync(sample, 'utf8').split('\n')) {
    if (!line) continue
    const envelope = JSON.parse(line) as { header: Record<string, unknown>; message: Record<string, unknown> }
    if (envelope.message.event === 'FSDJump' && Array.isArray(envelope.message.Factions)) {
      const now = new Date().toISOString()
      envelope.message.timestamp = now.replace(/\.\d+Z$/, 'Z')
      envelope.header.gatewayTimestamp = now
      return { envelope, system: String(envelope.message.StarSystem) }
    }
  }
  throw new Error('No FSDJump in the sample')
}

/** Run the service with extra settings; `onOutput` sees everything it has printed so far. */
function runService(
  env: Record<string, string>,
  onOutput: (output: string, stop: () => void) => void = () => undefined,
) {
  const child = spawn(process.execPath, ['src/index.ts'], {
    cwd: serviceDir,
    env: {
      ...process.env,
      LOG_LEVEL: 'info',
      PORT: '0',
      BUGSNAG_ENABLED: 'false',
      POSTGRES_SCHEMA: TEST_SCHEMA,
      EDDN_RELAY: relay,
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

beforeAll(async () => {
  publisher = new Publisher()
  await publisher.bind('tcp://127.0.0.1:*')
  relay = publisher.lastEndpoint ?? ''
  loadEnv(serviceDir)
  settings = {
    ...databaseSettings(z.object(postgresEnv).parse(process.env), 'elitebgs-eddn-test'),
    schema: TEST_SCHEMA,
  }
  const setup = await freshSchema(settings)
  await setup.close()
})

afterAll(() => {
  publisher.close()
})

describe('the eddn_listener process', () => {
  it('finishes the messages it has received, then exits 0 on SIGTERM', async () => {
    const { envelope, system } = freshJump()
    const frame = deflateSync(JSON.stringify(envelope))
    let healthUrl: string | undefined
    let publishing: NodeJS.Timeout | undefined
    const result = await runService({}, (output, stop) => {
      const port = /Listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1]
      if (port && !healthUrl && output.includes('started')) {
        healthUrl = `http://127.0.0.1:${port}/health`
        // ZeroMQ subscribers join a moment after connecting: publish until the message arrives
        publishing = setInterval(() => {
          void publisher.send(frame)
          void fetch(healthUrl ?? '')
            .then((res) => res.json() as Promise<{ messages?: number }>)
            .then((health) => {
              if ((health.messages ?? 0) > 0 && publishing) {
                clearInterval(publishing)
                publishing = undefined
                stop()
              }
            })
            .catch(() => undefined)
        }, 100)
      }
    })
    clearInterval(publishing)
    expect(result.output).toContain('SIGTERM: shutting down')
    expect(result.output).toContain('shut down cleanly')
    expect(result.code).toBe(0)

    // The message received before the stop was stored, not cut off
    const check = openDatabase(settings)
    try {
      const row = await check.db
        .selectFrom('systems')
        .select('name')
        .where('name_lower', '=', system.toLowerCase())
        .executeTakeFirst()
      expect(row?.name).toBe(system)
    } finally {
      await check.close()
    }
  })

  it('drops and counts messages when its queue is full, and reports it', async () => {
    const frame = deflateSync(JSON.stringify(freshJump().envelope))
    let healthUrl: string | undefined
    let publishing: NodeJS.Timeout | undefined
    let queue: { done: number; dropped: number } | undefined
    // One at a time and no waiting room: a burst can't all be taken
    const result = await runService({ EDDN_CONCURRENCY: '1', EDDN_QUEUE_LIMIT: '0' }, (output, stop) => {
      const port = /Listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1]
      if (port && !healthUrl && output.includes('started')) {
        healthUrl = `http://127.0.0.1:${port}/health`
        publishing = setInterval(() => {
          for (let i = 0; i < 50; i++) void publisher.send(frame)
          void fetch(healthUrl ?? '')
            .then((res) => res.json() as Promise<{ queue?: { done: number; dropped: number } }>)
            .then((health) => {
              if (health.queue && health.queue.dropped > 0 && publishing) {
                queue = health.queue
                clearInterval(publishing)
                publishing = undefined
                stop()
              }
            })
            .catch(() => undefined)
        }, 100)
      }
    })
    clearInterval(publishing)
    expect(queue?.dropped).toBeGreaterThan(0)
    expect(result.output).toContain('EDDN queue full: dropping messages until it has room')
    expect(result.code).toBe(0)
  })

  it('refuses to start with more concurrent messages than database connections', async () => {
    const result = await runService({ EDDN_CONCURRENCY: '10', ELITEBGS_SKIP_DOTENV: 'true' })
    expect(result.output).toContain('EDDN_CONCURRENCY')
    expect(result.output).toContain('must be less than POSTGRES_MAX_CONNECTIONS (10)')
    expect(result.code).toBe(1)
  })

  it('exits 1 without subscribing when PostgreSQL is unreachable', async () => {
    // Nothing listens on port 1
    const result = await runService({ POSTGRES_URL: 'postgres://127.0.0.1:1/elite_bgs', ELITEBGS_SKIP_DOTENV: 'true' })
    expect(result.output).toContain('start-up failed')
    expect(result.output).not.toContain('Subscribed to the EDDN relay')
    expect(result.code).toBe(1)
  })
})
