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

// Characterization tests for /api/chartgenerator. The backend renders charts by
// POSTing Highcharts options (serialized JavaScript) to an export server on
// localhost:7801; a stub stands in for it and records exactly what is sent.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import request from 'supertest'
import http from 'node:http'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { startApp, stopApp, serveSelf } = require('./helpers/app')

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')

let ctx
let selfServer
let exportServer
let lastExportRequest

beforeAll(async () => {
  ctx = await startApp()
  selfServer = await serveSelf(ctx.app)
  exportServer = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      lastExportRequest = body
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(PNG)
    })
  })
  await new Promise((resolve) => exportServer.listen(7801, '127.0.0.1', resolve))
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
})

afterAll(async () => {
  vi.useRealTimers()
  await new Promise((resolve) => exportServer.close(resolve))
  await new Promise((resolve) => selfServer.close(resolve))
  await stopApp(ctx.mongoose)
})

/** Extract the multipart form fields the backend sent to the export server. */
function formFields(body) {
  const fields = new Map()
  for (const part of body.split(/--[-\w]+\r\n/)) {
    const m = part.match(/name="([^"]+)"\r\n(?:[^\r\n]+\r\n)*\r\n([\s\S]*?)\r\n(--|$)/)
    if (m) fields.set(m[1], m[2])
  }
  return Object.fromEntries(fields)
}

const endpoints = [
  'factions/influence',
  'factions/state',
  'factions/active',
  'factions/pending',
  'factions/recovering',
  'factions/happiness',
  'systems/influence',
  'systems/state',
  'systems/active',
  'systems/pending',
  'systems/recovering',
  'systems/happiness'
]

describe('GET /api/chartgenerator', () => {
  for (const endpoint of endpoints) {
    it(endpoint, async () => {
      const kind = endpoint.split('/')[0]
      const docs = kind === 'factions' ? ctx.fixtures.ebgsfactionv5 : ctx.fixtures.ebgssystemv5
      const name = [...docs].sort((a, b) => a.name_lower.localeCompare(b.name_lower))[0].name
      const ticks = ctx.fixtures.ticktimesv4.map((t) => Date.parse(t.time.$date)).sort()
      lastExportRequest = undefined
      const res = await request(ctx.app)
        .get(`/api/chartgenerator/${endpoint}`)
        .query({ name, timeMin: ticks[0], timeMax: ctx.now.getTime(), theme: 'light' })
      const sent = lastExportRequest ? formFields(lastExportRequest) : null
      expect({ status: res.status, contentType: res.headers['content-type'], sent }).toMatchSnapshot()
    })
  }

  it('tick', async () => {
    lastExportRequest = undefined
    const res = await request(ctx.app).get('/api/chartgenerator/tick').query({ theme: 'dark' })
    const sent = lastExportRequest ? formFields(lastExportRequest) : null
    expect({ status: res.status, contentType: res.headers['content-type'], sent }).toMatchSnapshot()
  })

  it('unknown name', async () => {
    const res = await request(ctx.app).get('/api/chartgenerator/factions/influence').query({ name: 'Nobody' })
    expect({ status: res.status, body: res.text.slice(0, 200) }).toMatchSnapshot()
  })
})
