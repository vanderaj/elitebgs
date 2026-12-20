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

// /api/chartgenerator renders the shared ECharts charts on the server: SVG in-process, PNG
// converted from it with resvg. chart-data.test.js checks the data; these check the images.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import request from 'supertest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { startApp, stopApp } = require('./helpers/app')

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

let ctx
let window

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const ticks = ctx.fixtures.ticktimesv4.map((t) => Date.parse(t.time.$date)).sort()
  window = { timeMin: ticks[0], timeMax: ctx.now.getTime() }
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp(ctx.mongoose)
})

const firstName = (docs) => [...docs].sort((a, b) => a.name_lower.localeCompare(b.name_lower))[0].name
const nameFor = (kind) => firstName(kind === 'factions' ? ctx.fixtures.ebgsfactionv5 : ctx.fixtures.ebgssystemv5)

/** supertest buffers image/png but not image/svg+xml; collect either as a Buffer. */
const binary = (res, done) => {
  const chunks = []
  res.on('data', (c) => chunks.push(c))
  res.on('end', () => done(null, Buffer.concat(chunks)))
}

const get = (path, query) => request(ctx.app).get(`/api/chartgenerator/${path}`).query(query).buffer(true).parse(binary)

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) })

describe('GET /api/chartgenerator', () => {
  for (const kind of ['factions', 'systems']) {
    for (const chart of ['influence', 'state', 'active', 'pending', 'recovering', 'happiness']) {
      it(`${kind}/${chart} as PNG`, async () => {
        const res = await get(`${kind}/${chart}`, { name: nameFor(kind), ...window })
        expect(res.status).toBe(200)
        expect(res.headers['content-type']).toBe('image/png')
        expect(res.body.subarray(0, 8)).toEqual(PNG_SIGNATURE)
        expect(pngSize(res.body).width).toBe(2400)
        expect(res.headers['content-disposition']).toMatch(/^inline; filename="[\w.-]+\.png"$/)
      })
    }
  }

  it('draws SVG with format=svg, locked down', async () => {
    const name = nameFor('systems')
    const res = await get('systems/influence', { name, ...window, format: 'svg', theme: 'dark' })
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('image/svg+xml; charset=utf-8')
    expect(res.headers['content-security-policy']).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox")
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    const svg = res.body.toString('utf8')
    expect(svg).toMatch(/^<svg[\s>]/)
    expect(svg).toContain(`${name}: Influence`)
    expect(svg).not.toMatch(/<script|<foreignObject|\son\w+=/i)
  })

  it('escapes names in SVG', async () => {
    // Names come from players via EDDN; make one hostile
    const name = nameFor('factions')
    const hostile = '<script>alert(1)</script> & "x"'
    const factions = ctx.mongoose.connection.db.collection('ebgsfactionv5')
    await factions.updateOne({ name }, { $set: { name: hostile, name_lower: hostile.toLowerCase() } })
    try {
      const res = await get('factions/influence', { name: hostile, ...window, format: 'svg' })
      expect(res.status).toBe(200)
      const svg = res.body.toString('utf8')
      expect(svg).not.toContain('<script')
      expect(svg).toContain('&lt;script&gt;')
      expect(res.headers['content-disposition']).toMatch(/^inline; filename="[\w.-]+\.svg"$/)
    } finally {
      await factions.updateOne({ name: hostile }, { $set: { name, name_lower: name.toLowerCase() } })
    }
  })

  it('tick', async () => {
    const res = await get('tick', { theme: 'dark' })
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('image/png')
    expect(res.body.subarray(0, 8)).toEqual(PNG_SIGNATURE)
  })

  it('404 for an unknown name', async () => {
    const res = await request(ctx.app).get('/api/chartgenerator/factions/influence').query({ name: 'Nobody' })
    expect(res.status).toBe(404)
    expect(res.text).toContain('No data for this name and time window')
  })

  it('404 for an unknown chart', async () => {
    const res = await request(ctx.app)
      .get('/api/chartgenerator/factions/nonsense')
      .query({ name: nameFor('factions') })
    expect(res.status).toBe(404)
  })

  it('400 for an unknown format', async () => {
    const res = await request(ctx.app).get('/api/chartgenerator/tick').query({ format: 'gif' })
    expect(res.status).toBe(400)
  })
})
