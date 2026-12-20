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

// The chart images must show the same data as the Highcharts generator they replaced.
// test/fixtures/charts/legacy-series.json holds what that generator sent for each chart
// (taken from its last snapshots); the shared builders must produce the same lines,
// periods and tick points from the same API responses.

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import * as charts from '../../shared/charts/index.ts'
import { labelFor } from '../src/routes/chart_generator.ts'
import legacy from './fixtures/charts/legacy-series.json' with { type: 'json' }
import { type FixtureDoc, type TestContext, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
let query: { timeMin: number; timeMax: number }
// The legacy series, by "kind/chart"
const expected = legacy as unknown as Record<string, unknown>

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const ticks = ctx.fixtures.ticktimesv4.map((t) => Date.parse(t.time.$date as string)).sort()
  query = { timeMin: ticks[0] ?? 0, timeMax: ctx.now.getTime() }
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

/** The same entity the old characterization tests charted: the first by name. */
const firstName = (docs: FixtureDoc[]): string =>
  [...docs].sort((a, b) => a.name_lower.localeCompare(b.name_lower))[0]?.name

async function history(kind: string) {
  const docs = kind === 'factions' ? ctx.fixtures.ebgsfactionv5 : ctx.fixtures.ebgssystemv5
  const extra = kind === 'systems' ? { factionDetails: true, factionHistory: true } : {}
  const res = await request(ctx.app)
    .get(`/api/ebgs/v6/${kind}`)
    .query({ name: firstName(docs), ...query, ...extra })
  expect(res.status).toBe(200)
  return res.body.docs[0]
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
const comparePeriods = (a: unknown[], b: unknown[]) => a.join('\u0000').localeCompare(b.join('\u0000'))

describe('chart data matches the Highcharts generator', () => {
  for (const kind of ['factions', 'systems']) {
    it(`${kind}/influence`, async () => {
      const doc = await history(kind)
      const lines = kind === 'factions' ? charts.factionInfluence(doc) : charts.systemInfluence(doc)
      expect({ lines: [...lines].sort(byName) }).toEqual(expected[`${kind}/influence`])
    })

    for (const chart of ['state', 'active', 'pending', 'recovering', 'happiness'] as const) {
      it(`${kind}/${chart}`, async () => {
        const doc = await history(kind)
        const now = Date.now()
        const timeline =
          kind === 'factions' ? charts.factionTimeline(doc, chart, now) : charts.systemTimeline(doc, chart, now)
        const label = labelFor(chart)
        expect({
          rows: [...timeline.rows].sort(),
          periods: timeline.periods.map((p) => [p.row, label(p.value), p.start, p.end]).sort(comparePeriods),
        }).toEqual(expected[`${kind}/${chart}`])
      })
    }
  }

  it('tick', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/ticks')
    expect(res.status).toBe(200)
    expect({ points: charts.tickPoints(res.body) }).toEqual(legacy.tick)
  })
})
