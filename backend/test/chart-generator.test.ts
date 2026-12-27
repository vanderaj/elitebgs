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

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { MAX_RUNNING, MAX_WAITING, svgToPng } from '../src/modules/charts/png.ts'
import { MAX_SERIES, limitSeries, timelineEnd } from '../src/modules/charts/series.ts'
import { type FixtureRow, type TestContext, startApp, stopApp } from './helpers/app.ts'

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

let ctx: TestContext
let window: { timeMin: number; timeMax: number }

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const ticks = ctx.fixtures.ticks.map((t) => Date.parse(t.time as string)).sort()
  window = { timeMin: ticks[0] ?? 0, timeMax: ctx.now.getTime() }
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

const firstName = (docs: FixtureRow[]): string =>
  [...docs].sort((a, b) => a.name_lower.localeCompare(b.name_lower))[0]?.name
const nameFor = (kind: string) => firstName(kind === 'factions' ? ctx.fixtures.factions : ctx.fixtures.systems)

/** supertest buffers image/png but not image/svg+xml; collect either as a Buffer. */
const binary = (res: request.Response, done: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = []
  res.on('data', (c: Buffer) => chunks.push(c))
  res.on('end', () => {
    done(null, Buffer.concat(chunks))
  })
}

const get = (path: string, query: Record<string, unknown>) =>
  request(ctx.app).get(`/api/chartgenerator/${path}`).query(query).buffer(true).parse(binary)

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (buf: Buffer) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) })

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
    const rename = (from: string, to: string) =>
      ctx.db.updateTable('factions').set({ name: to, name_lower: to.toLowerCase() }).where('name', '=', from).execute()
    await rename(name, hostile)
    try {
      const res = await get('factions/influence', { name: hostile, ...window, format: 'svg' })
      expect(res.status).toBe(200)
      const svg = res.body.toString('utf8')
      expect(svg).not.toContain('<script')
      expect(svg).toContain('&lt;script&gt;')
      expect(res.headers['content-disposition']).toMatch(/^inline; filename="[\w.-]+\.svg"$/)
    } finally {
      await rename(hostile, name)
    }
  })

  it('draws a window with no changes in it from the values carried into it with carryForward', async () => {
    // After every recorded change: nothing in the window itself
    const last = Math.max(...ctx.fixtures.faction_history.map((r) => Date.parse(r.updated_at as string)))
    const name = nameFor('factions')
    const faction = ctx.fixtures.factions.find((f) => f.name === name)
    const system = ctx.fixtures.faction_presence.find((p) => p.faction_id === faction?._id)?.system_name as string
    const quiet = { name, timeMin: last + 1000, timeMax: ctx.now.getTime(), format: 'svg' }
    const plain = await get('factions/influence', quiet)
    expect(plain.body.toString('utf8')).not.toContain(system)
    const res = await get('factions/influence', { ...quiet, carryForward: true })
    expect(res.status).toBe(200)
    expect(res.body.toString('utf8')).toContain(system)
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

describe('chart limits', () => {
  it(`keeps the ${String(MAX_SERIES)} systems with the highest latest influence`, () => {
    const records: { system: string; updated_at: string; influence: number; left?: boolean }[] = []
    for (let i = 0; i < MAX_SERIES + 20; i++) {
      // Older entries say otherwise: the latest one counts
      records.push({ system: `S${String(i)}`, updated_at: '2026-12-01T00:00:00Z', influence: 1 - i / 100 })
      records.push({ system: `S${String(i)}`, updated_at: '2026-12-02T00:00:00Z', influence: i / 100 })
    }
    // The strongest system has just been left: it counts as 0
    records.push({
      system: `S${String(MAX_SERIES + 19)}`,
      updated_at: '2026-12-03T00:00:00Z',
      influence: 0,
      left: true,
    })
    const { records: kept, total, shown } = limitSeries(records, (r) => r.system)
    expect({ total, shown }).toEqual({ total: MAX_SERIES + 20, shown: MAX_SERIES })
    const systems = new Set(kept.map((r) => r.system))
    expect(systems.size).toBe(MAX_SERIES)
    expect(systems.has(`S${String(MAX_SERIES + 19)}`)).toBe(false)
    expect(systems.has(`S${String(MAX_SERIES + 18)}`)).toBe(true)
    expect(systems.has('S0')).toBe(false)
    // Under the limit, nothing changes
    expect(limitSeries(records.slice(0, 10), (r) => r.system).records).toHaveLength(10)
  })

  it('ends state timelines at the end of the window, or now when that is later (#150)', () => {
    const now = Date.parse('2026-12-21T00:00:00Z')
    const past = Date.parse('2026-12-01T00:00:00Z')
    expect(timelineEnd(String(past), now)).toBe(past)
    expect(timelineEnd(String(now + 86_400_000), now)).toBe(now)
    expect(timelineEnd(undefined, now)).toBe(now)
  })

  it('converts PNGs in a child process: a failed render fails only that image', async () => {
    await expect(svgToPng('this is not an SVG', 100)).rejects.toThrow(/PNG rendering failed/)
    const png = await svgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', 20)
    expect(png.subarray(0, 8)).toEqual(PNG_SIGNATURE)
  })

  it('answers 503 when too many images are already waiting to be drawn', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'
    const results = await Promise.allSettled(
      Array.from({ length: MAX_RUNNING + MAX_WAITING + 1 }, () => svgToPng(svg, 20)),
    )
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(rejected).toHaveLength(1)
    expect(rejected[0]?.reason).toMatchObject({ status: 503 })
  })
})
