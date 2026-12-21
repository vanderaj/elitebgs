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

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import {
  bool,
  bugsnagEnv,
  closeHttp,
  createLogger,
  formatConfigError,
  httpEnv,
  listenHttp,
  loadConfig,
  loadEnv,
  parsePort,
  requireWhen,
} from '../src/index.ts'

describe('loadEnv', () => {
  let dir: string
  const saved = { ...process.env }
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'elitebgs-env-'))
    delete process.env.CREDENTIALS_DIRECTORY
    delete process.env.ELITEBGS_SKIP_DOTENV
    delete process.env.EBGS_TEST_A
    delete process.env.EBGS_TEST_B
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
    process.env = { ...saved }
  })

  it('reads the systemd credential first and never overrides a variable already set', () => {
    const credentials = mkdtempSync(path.join(dir, 'credentials-'))
    const service = mkdtempSync(path.join(dir, 'service-'))
    writeFileSync(path.join(credentials, 'secrets.env'), 'EBGS_TEST_A=from-credential\n')
    writeFileSync(path.join(service, '.env'), 'EBGS_TEST_A=from-dotenv\nEBGS_TEST_B=from-dotenv\n')
    process.env.CREDENTIALS_DIRECTORY = credentials
    process.env.EBGS_TEST_B = 'already-set'
    loadEnv(service)
    expect(process.env.EBGS_TEST_A).toBe('from-credential')
    expect(process.env.EBGS_TEST_B).toBe('already-set')
  })

  it('skips the .env files when ELITEBGS_SKIP_DOTENV=true', () => {
    writeFileSync(path.join(dir, '.env'), 'EBGS_TEST_A=from-dotenv\n')
    process.env.ELITEBGS_SKIP_DOTENV = 'true'
    loadEnv(dir)
    expect(process.env.EBGS_TEST_A).toBeUndefined()
  })
})

describe('config helpers', () => {
  it('names invalid settings without their values', () => {
    const result = z.object({ SECRET: z.string().min(32) }).safeParse({ SECRET: 'hunter2' })
    expect(result.success).toBe(false)
    const message = formatConfigError('svc', result.error ?? { issues: [] })
    expect(message).toContain('[svc] invalid configuration')
    expect(message).toContain('SECRET')
    expect(message).not.toContain('hunter2')
  })

  it('parses booleans, defaults HOST and PORT, and requires the Bugsnag key when enabled', () => {
    const schema = z
      .object({ ...httpEnv('3999'), ...bugsnagEnv, FLAG: bool.prefault('false') })
      .superRefine((env, ctx) => {
        requireWhen(env, ctx, 'BUGSNAG_ENABLED', 'BUGSNAG_API_KEY')
      })
    expect(schema.parse({})).toMatchObject({ HOST: '127.0.0.1', PORT: '3999', BUGSNAG_ENABLED: false, FLAG: false })
    expect(schema.parse({ FLAG: 'true' }).FLAG).toBe(true)
    expect(schema.safeParse({ FLAG: 'yes' }).success).toBe(false)
    const missing = schema.safeParse({ BUGSNAG_ENABLED: 'true' })
    expect(missing.error?.issues[0]).toMatchObject({
      path: ['BUGSNAG_API_KEY'],
      message: 'required when BUGSNAG_ENABLED=true',
    })
  })

  it('loadConfig exits 1 on invalid settings', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exit')
    })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    process.env.ELITEBGS_SKIP_DOTENV = 'true'
    try {
      expect(() =>
        loadConfig({ service: 'svc', dir: tmpdir(), schema: z.object({ EBGS_SURELY_UNSET: z.string() }) }),
      ).toThrow('exit')
      expect(exit).toHaveBeenCalledWith(1)
      expect(String(error.mock.calls[0]?.[0])).toContain('EBGS_SURELY_UNSET')
    } finally {
      exit.mockRestore()
      error.mockRestore()
      delete process.env.ELITEBGS_SKIP_DOTENV
    }
  })
})

const logger = createLogger({ service: 'test', version: '0.0.0', level: 'silent' })

describe('HTTP', () => {
  it('parses ports and pipe paths', () => {
    expect(parsePort('3011')).toBe(3011)
    expect(parsePort('/run/elitebgs.sock')).toBe('/run/elitebgs.sock')
  })

  it('listens, serves, and closes', async () => {
    const server = await listenHttp((_req, res) => res.end('ok'), { host: '127.0.0.1', port: '0', logger })
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    expect(await (await fetch(`http://127.0.0.1:${String(port)}/`)).text()).toBe('ok')
    await closeHttp(server)
    expect(server.listening).toBe(false)
  })

  it('says when the port is already in use', async () => {
    const taken = createServer()
    await new Promise<void>((resolve) => taken.listen(0, '127.0.0.1', resolve))
    const address = taken.address()
    const port = typeof address === 'object' && address ? String(address.port) : '0'
    await expect(listenHttp(() => undefined, { host: '127.0.0.1', port, logger })).rejects.toThrow(
      `Port ${port} is already in use`,
    )
    await new Promise((resolve) => taken.close(resolve))
  })

  it('cuts connections still busy after the grace period', async () => {
    const server = await listenHttp(() => undefined, { host: '127.0.0.1', port: '0', logger })
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const hanging = fetch(`http://127.0.0.1:${String(port)}/`).catch(() => 'cut')
    await new Promise((resolve) => setTimeout(resolve, 50))
    await closeHttp(server, 100)
    expect(await hanging).toBe('cut')
  })
})
