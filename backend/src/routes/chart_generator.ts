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

// Chart images: the same charts as the website, drawn with Apache ECharts on the server from the
// shared builders in shared/charts. SVG is drawn in-process; PNG (the default) is converted from
// it with resvg. No export server.

import * as echarts from 'echarts'
import express, { type Request, type RequestHandler, type Response } from 'express'

import { BadRequestError, NotFoundError } from '@elitebgs/service'

import * as charts from '../../../shared/charts/index.ts'
import { FDevIDs } from '../fdevids.ts'
import { svgToPng } from '../modules/charts/png.ts'
import { major as apiMajor, validateQuery } from '../modules/openapi/index.ts'

// With no canvas, ECharts estimates text widths, and the font resvg draws with is wider than
// its guess: long faction names spilled past the edge. Measure generously instead (0.6 em per
// character is wider than Roboto's average), so label room and truncation err on the safe side.
echarts.setPlatformAPI({
  measureText(text: string, font?: string) {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font ?? '')?.[1] ?? 12)
    return { width: text.length * size * 0.6 }
  },
})

export const router = express.Router()

// Check the query string against the OpenAPI spec before doing any work
router.use('/factions', validateQuery('renderFactionChart'))
router.use('/systems', validateQuery('renderSystemChart'))
router.use('/tick', validateQuery('renderTickChart'))

// The data comes from this site's own public API, so the images show exactly what the API
// serves. The call goes back to this very server, on the local address and port the request
// arrived on (never the Host header, which the client controls), and times out instead of
// hanging the request.
const API_TIMEOUT_MS = 15000
const WIDTH = 1200
const PNG_SCALE = 2
// A faction in 1,000+ systems would get a line or row for each: unreadable, and big enough to
// break the renderer. Images show the systems (or factions) with the highest latest influence.
export const MAX_SERIES = 50
// Nothing within MAX_SERIES should come near this; it is a last guard for the renderer
const MAX_HEIGHT = 6000

/** The chart query parameters, already checked against the spec. */
interface ChartQuery {
  name?: string
  timeMin?: string
  timeMax?: string
  theme?: string
  format?: string
}

/** A faction or system with its history, as the public API returns it. */
type Entity = charts.SystemHistory & charts.FactionHistory & { name: string }

/** The base URL of this server as seen from itself: the request's local socket address. */
function selfUrl(req: Request): string {
  const { localAddress = '127.0.0.1', localPort } = req.socket
  const host = localAddress.includes(':') ? `[${localAddress}]` : localAddress
  return `http://${host}:${String(localPort)}`
}

/** GET JSON from this site's API at `path` with query `qs` (undefined values skipped); throws on a non-2xx status. */
async function getApi(req: Request, path: string, qs: Record<string, string | undefined> = {}): Promise<unknown> {
  const target = new URL(`${selfUrl(req)}/api/ebgs/v${String(apiMajor)}${path}`)
  for (const [key, value] of Object.entries(qs)) {
    if (value !== undefined) target.searchParams.append(key, value)
  }
  const res = await fetch(target, { signal: AbortSignal.timeout(API_TIMEOUT_MS) })
  if (!res.ok) {
    throw new Error(`${String(res.status)} - ${await res.text()}`)
  }
  return res.json()
}

const themeFor = (query: ChartQuery) =>
  query.theme === 'dark' ? charts.chartTheme(true, '#121212') : charts.chartTheme(false, '#FFFFFF')

const nameOf = (kind: string) => (value: string) => FDevIDs[kind]?.[value]?.name ?? value

const TITLES = {
  influence: 'Influence',
  state: 'State',
  active: 'Active states',
  pending: 'Pending states',
  recovering: 'Recovering states',
  happiness: 'Happiness',
}
type ChartName = keyof typeof TITLES

const isChartName = (chart: string): chart is ChartName => Object.hasOwn(TITLES, chart)

const windowText = (timeMin?: string, timeMax?: string) =>
  timeMin !== undefined && timeMax !== undefined
    ? `${charts.formatUtc(Number(timeMin))} – ${charts.formatUtc(Number(timeMax))}`
    : undefined

/** Display names for timeline values, shared with the chart data tests. */
export function labelFor(chart: charts.TimelineKind): (value: string) => string {
  return nameOf(chart === 'happiness' ? 'happiness' : 'state')
}

/** Keep the records of the MAX_SERIES keys (systems or factions) with the highest latest influence. */
export function limitSeries<T extends { updated_at: string; influence: number; left?: boolean }>(
  records: T[],
  keyOf: (record: T) => string,
): { records: T[]; total: number; shown: number } {
  const latest = new Map<string, number>()
  for (const record of [...records].sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))) {
    latest.set(keyOf(record), record.left ? 0 : record.influence)
  }
  const total = latest.size
  if (total <= MAX_SERIES) return { records, total, shown: total }
  const keep = new Set(
    [...latest]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_SERIES)
      .map(([key]) => key),
  )
  return { records: records.filter((r) => keep.has(keyOf(r))), total, shown: MAX_SERIES }
}

/** Draw `option` and send it as SVG or PNG; `filename` is made safe for the header. */
async function send(
  res: Response,
  query: ChartQuery,
  option: echarts.EChartsCoreOption,
  height: number,
  filename: string,
): Promise<void> {
  if (height > MAX_HEIGHT) {
    throw new BadRequestError('This chart would be too tall to draw: use a shorter time window')
  }
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: WIDTH, height })
  let svg: string
  try {
    chart.setOption(option)
    svg = chart.renderToSVGString()
  } finally {
    chart.dispose()
  }
  const safeName = filename.replace(/[^\w.-]+/g, '_').slice(0, 150)
  if (query.format === 'svg') {
    res.set('Content-Type', 'image/svg+xml; charset=utf-8')
    // Opened directly, an SVG is a document on this origin: let it run nothing and load nothing
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Disposition', `inline; filename="${safeName}.svg"`)
    res.send(svg)
    return
  }
  const png = await svgToPng(svg, WIDTH * PNG_SCALE)
  res.set('Content-Type', 'image/png')
  res.set('Content-Disposition', `inline; filename="${safeName}.png"`)
  res.send(png)
}

/** A faction's or system's history from the API, or 404 when there is none. */
async function history(req: Request, kind: 'factions' | 'systems', query: ChartQuery): Promise<Entity> {
  const qs = { name: query.name, timeMin: query.timeMin, timeMax: query.timeMax }
  const page = (
    kind === 'factions'
      ? await getApi(req, '/factions', qs)
      : await getApi(req, '/systems', { ...qs, factionDetails: 'true', factionHistory: 'true' })
  ) as { docs?: Entity[] }
  const doc = page.docs?.[0]
  if (!doc) {
    throw new NotFoundError('No data for this name and time window')
  }
  return doc
}

const entityChart =
  (kind: 'factions' | 'systems'): RequestHandler<{ chart: string }> =>
  async (req, res, next) => {
    try {
      const chart = req.params.chart
      // The spec lists the chart names; anything else is not a route
      if (!isChartName(chart)) {
        next()
        return
      }
      const query = req.query as ChartQuery
      const fetched = await history(req, kind, query)
      // Rows and lines are factions in a system's charts, systems in a faction's
      let doc: Entity
      let limited: { total: number; shown: number }
      if (kind === 'systems') {
        const result = limitSeries(fetched.faction_history ?? [], (r) => r.faction_name)
        doc = { ...fetched, faction_history: result.records }
        limited = result
      } else {
        const result = limitSeries(fetched.history ?? [], (r) => r.system)
        doc = { ...fetched, history: result.records }
        limited = result
      }
      const noun = kind === 'systems' ? 'factions' : 'systems'
      const subtext = [
        windowText(query.timeMin, query.timeMax),
        limited.shown < limited.total
          ? `The ${String(limited.shown)} of ${String(limited.total)} ${noun} with the highest influence`
          : undefined,
      ]
        .filter(Boolean)
        .join(' · ')
      const options: charts.ChartOptions = {
        theme: themeFor(query),
        width: WIDTH,
        title: { text: `${doc.name}: ${TITLES[chart]}`, ...(subtext ? { subtext } : {}) },
      }
      const filename = `${doc.name}-${String(query.timeMin)}-${String(query.timeMax)}-${chart}`
      if (chart === 'influence') {
        const lines = kind === 'systems' ? charts.systemInfluence(doc) : charts.factionInfluence(doc)
        const height =
          600 +
          charts.legendExtra(
            lines.map((line) => line.name),
            options,
          )
        await send(res, query, charts.influenceOption(lines, options), height, filename)
        return
      }
      const now = Date.now()
      const timeline =
        kind === 'systems' ? charts.systemTimeline(doc, chart, now) : charts.factionTimeline(doc, chart, now)
      const label = labelFor(chart)
      const height =
        charts.timelineHeight(timeline) +
        charts.TITLE_HEIGHT +
        charts.legendExtra(charts.timelineLegend(timeline, label), options)
      await send(res, query, charts.timelineOption(timeline, label, options), height, filename)
    } catch (err) {
      next(err)
    }
  }

router.get('/factions/:chart', entityChart('factions'))
router.get('/systems/:chart', entityChart('systems'))

router.get('/tick', async (req, res, next) => {
  try {
    const query = req.query as ChartQuery
    const ticks = await getApi(req, '/ticks', { timeMin: query.timeMin, timeMax: query.timeMax })
    if (!Array.isArray(ticks) || ticks.length === 0) {
      throw new NotFoundError('No ticks in this time window')
    }
    const subtext = windowText(query.timeMin, query.timeMax)
    const options: charts.ChartOptions = {
      theme: themeFor(query),
      width: WIDTH,
      title: { text: 'Tick times', ...(subtext === undefined ? {} : { subtext }) },
    }
    await send(
      res,
      query,
      charts.tickOption(charts.tickPoints(ticks as charts.Tick[]), options),
      500,
      `tick-${String(query.timeMin)}-${String(query.timeMax)}`,
    )
  } catch (err) {
    next(err)
  }
})
