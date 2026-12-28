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

import { Writable } from 'node:stream'

import express from 'express'
import { describe, expect, it } from 'vitest'

import {
  accessLog,
  loggableUrl,
  BadRequestError,
  createLogger,
  createReporter,
  isClientError,
  prepareReport,
  isOperational,
  listenHttp,
  closeHttp,
  NotFoundError,
  OperationalError,
  UnavailableError,
} from '../src/index.ts'

/** A logger writing to memory, and the parsed lines it wrote. */
function memoryLogger(level = 'info') {
  const lines: Record<string, unknown>[] = []
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) {
        lines.push(JSON.parse(line) as Record<string, unknown>)
      }
      done()
    },
  })
  return { logger: createLogger({ service: 'test', version: '9.9.9', level, destination }), lines }
}

describe('createLogger', () => {
  it('writes one JSON line per event with level name, service, version and time', () => {
    const { logger, lines } = memoryLogger()
    logger.info({ system: 'Sol' }, 'tracked')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ level: 'info', service: 'test', version: '9.9.9', system: 'Sol', msg: 'tracked' })
    expect(typeof lines[0]?.time).toBe('string')
    expect(lines[0]).not.toHaveProperty('pid')
  })

  it('leaves out levels below its own', () => {
    const { logger, lines } = memoryLogger('warn')
    logger.info('quiet')
    logger.warn('loud')
    expect(lines.map((line) => line.msg)).toEqual(['loud'])
  })

  it('redacts secrets, cookies and the EDDN uploader id', () => {
    const { logger, lines } = memoryLogger()
    logger.info({
      req: { headers: { cookie: 'connect.sid=abc', authorization: 'Bearer xyz', host: 'example' } },
      settings: { password: 'p', secret: 's', token: 't', apiKey: 'k' },
      message: { header: { uploaderID: 'cmdr', softwareName: 'EDMC' } },
      metaData: { message: { header: { uploaderID: 'cmdr' } } },
    })
    const text = JSON.stringify(lines[0])
    for (const value of ['abc', 'xyz', '"p"', '"s"', '"t"', '"k"', 'cmdr']) expect(text).not.toContain(value)
    expect(text).toContain('example')
    expect(text).toContain('EDMC')
  })
})

describe('accessLog', () => {
  async function serve(logger: ReturnType<typeof memoryLogger>['logger']) {
    const app = express()
    app.use(accessLog(logger))
    app.get('/health', (_req, res) => res.send('ok'))
    app.get('/ok', (_req, res) => res.send('ok'))
    app.get('/missing', (_req, res) => res.status(404).send('no'))
    app.get('/broken', (_req, res) => res.status(500).send('no'))
    const server = await listenHttp(app, {
      host: '127.0.0.1',
      port: '0',
      logger: createLogger({ service: 't', version: '0', level: 'silent' }),
    })
    const address = server.address()
    const base = `http://127.0.0.1:${String(typeof address === 'object' && address ? address.port : 0)}`
    return { server, base }
  }

  it('logs each request with its status at a level to match, but not /health or headers', async () => {
    const { logger, lines } = memoryLogger()
    const { server, base } = await serve(logger)
    for (const route of ['/health', '/ok?name=sol', '/missing', '/broken']) {
      await fetch(base + route, { headers: { cookie: 'connect.sid=secret-session' } })
    }
    await closeHttp(server)
    const requests = lines.map((line) => ({
      level: line.level,
      url: (line.req as { url: string }).url,
      status: (line.res as { statusCode: number }).statusCode,
    }))
    expect(requests).toEqual([
      { level: 'info', url: '/ok?name=sol', status: 200 },
      { level: 'warn', url: '/missing', status: 404 },
      { level: 'error', url: '/broken', status: 500 },
    ])
    expect(JSON.stringify(lines)).not.toContain('secret-session')
    expect(typeof lines[0]?.responseTime).toBe('number')
  })

  it("leaves secret query values out of the URL it logs (an OAuth callback's code and state)", async () => {
    const { logger, lines } = memoryLogger()
    const { server, base } = await serve(logger)
    await fetch(`${base}/ok?code=oauth-code-123&state=st-456&name=sol`)
    await closeHttp(server)
    expect((lines[0]?.req as { url: string }).url).toBe('/ok?code=%5Bredacted%5D&state=%5Bredacted%5D&name=sol')
    expect(JSON.stringify(lines)).not.toMatch(/oauth-code-123|st-456/)
    expect(loggableUrl('/api/ebgs/v6/factions?name=sol&API_KEY=k')).toBe(
      '/api/ebgs/v6/factions?name=sol&API_KEY=%5Bredacted%5D',
    )
    expect(loggableUrl('/api/ebgs/v6/factions?name=a%20b')).toBe('/api/ebgs/v6/factions?name=a%20b')
  })
})

describe('createReporter', () => {
  it('logs the error with its metadata, and resolves at once when Bugsnag is off', async () => {
    const { logger, lines } = memoryLogger()
    const reporter = createReporter({ enabled: false, version: '0', logger })
    expect(reporter.client).toBeNull()
    await reporter.reportError(new Error('lost the relay'), { relay: 'tcp://x:1' })
    await reporter.reportError('not an Error')
    expect(lines[0]).toMatchObject({ level: 'error', msg: 'lost the relay', relay: 'tcp://x:1' })
    expect((lines[0]?.err as { stack: string }).stack).toContain('lost the relay')
    expect(lines[1]).toMatchObject({ msg: 'not an Error' })
  })
})

describe('prepareReport (Bugsnag onError)', () => {
  it('drops client errors, which are answered and in the access log', () => {
    const bodyParserError = Object.assign(new Error('Unexpected token'), { status: 400, expose: true })
    for (const err of [new BadRequestError('Add system or systemId'), new NotFoundError(), bodyParserError]) {
      expect(isClientError(err)).toBe(true)
      expect(prepareReport({ originalError: err, request: {} })).toBe(false)
    }
    expect(isClientError({ statusCode: 403 })).toBe(true)
  })

  it('keeps faults, and takes secret values out of the URL', () => {
    const event = { originalError: new UnavailableError('database down'), request: { url: '/auth/cb?code=abc&x=1' } }
    expect(prepareReport(event)).toBe(true)
    expect(event.request.url).toBe('/auth/cb?code=%5Bredacted%5D&x=1')
    for (const err of [new Error('bug'), 'a string', null, { status: '400' }, { status: 302 }]) {
      expect(isClientError(err)).toBe(false)
    }
  })
})

describe('operational errors', () => {
  it('carry a status, and expose only client errors', () => {
    const cases = [
      [new BadRequestError('bad'), 400, true, 'BadRequestError'],
      [new NotFoundError(), 404, true, 'NotFoundError'],
      [new UnavailableError('busy'), 503, false, 'UnavailableError'],
      [new OperationalError(409, 'conflict'), 409, true, 'OperationalError'],
    ] as const
    for (const [error, status, expose, name] of cases) {
      expect(error).toBeInstanceOf(OperationalError)
      expect(error).toBeInstanceOf(Error)
      expect(error.status).toBe(status)
      expect(error.expose).toBe(expose)
      expect(error.name).toBe(name)
      expect(isOperational(error)).toBe(true)
    }
    expect(new NotFoundError().message).toBe('Not Found')
    expect(isOperational(new TypeError('x'))).toBe(false)
    expect(new BadRequestError('bad', { cause: 'why' }).cause).toBe('why')
  })
})
