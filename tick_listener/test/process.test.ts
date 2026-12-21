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

// The service as a process: it stops cleanly on SIGTERM, and doesn't start without its database.

import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'

import { databaseSettings, postgresEnv } from '@elitebgs/db'
import { freshSchema } from '@elitebgs/db/testing'
import { loadEnv } from '@elitebgs/service/env'
import { Server } from 'socket.io'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

// A test that fails or times out mustn't leave its service running (with no one reading its output)
const running = new Set<ChildProcess>()
afterEach(() => {
  for (const child of running) child.kill('SIGKILL')
  running.clear()
})

const TEST_SCHEMA = 'test_tick_listener'
const serviceDir = path.join(import.meta.dirname, '..')

let httpServer: HttpServer
let ioServer: Server
let tickUrl: string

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
      TICK_URL: tickUrl,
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
  httpServer = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('[]')
  })
  ioServer = new Server(httpServer)
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
  tickUrl = `http://127.0.0.1:${String((httpServer.address() as AddressInfo).port)}`

  loadEnv(serviceDir)
  const env = z.object(postgresEnv).parse(process.env)
  const setup = await freshSchema({ ...databaseSettings(env, 'elitebgs-tick-test'), schema: TEST_SCHEMA })
  await setup.close()
})

afterAll(async () => {
  await ioServer.close()
})

describe('the tick_listener process', () => {
  it('disconnects and exits 0 on SIGTERM', async () => {
    let stopping = false
    const result = await runService({}, (output, stop) => {
      if (!stopping && output.includes('Connected to the tick server')) {
        stopping = true
        stop()
      }
    })
    expect(result.output).toContain('SIGTERM: shutting down')
    expect(result.output).toContain('shut down cleanly')
    expect(result.code).toBe(0)
  })

  it('exits 1 without connecting anywhere when PostgreSQL is unreachable', async () => {
    // Nothing listens on port 1
    const result = await runService({ POSTGRES_URL: 'postgres://127.0.0.1:1/elite_bgs', ELITEBGS_SKIP_DOTENV: 'true' })
    expect(result.output).toContain('start-up failed')
    expect(result.output).not.toContain('Connected to the tick server')
    expect(result.output).not.toContain('Listening on')
    expect(result.code).toBe(1)
  })
})
