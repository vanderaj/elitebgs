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

'use strict'

// Chart images: the same charts as the website, drawn with Apache ECharts on the server from the
// shared builders in shared/charts. SVG is drawn in-process; PNG (the default) is converted from
// it with resvg. No export server.

const express = require('express')
const echarts = require('echarts')
const { Resvg } = require('@resvg/resvg-js')

const { major: apiMajor, validateQuery } = require('../modules/openapi')
const FDevIDs = require('../fdevids')
const { HttpError } = require('../modules/utilities/http_error')
// TypeScript with only erasable syntax: Node 26 loads it as it is
const charts = require('../../shared/charts/index.ts')

// With no canvas, ECharts estimates text widths, and the font resvg draws with is wider than
// its guess: long faction names spilled past the edge. Measure generously instead (0.6 em per
// character is wider than Roboto's average), so label room and truncation err on the safe side.
echarts.setPlatformAPI({
  measureText(text, font) {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font ?? '')?.[1] ?? 12)
    return { width: String(text).length * size * 0.6 }
  }
})

const router = express.Router()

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

/** The base URL of this server as seen from itself: the request's local socket address. */
function selfUrl(req) {
  const { localAddress, localPort } = req.socket
  const host = localAddress.includes(':') ? `[${localAddress}]` : localAddress
  return `http://${host}:${localPort}`
}

/** GET JSON from this site's API at `path` with query `qs` (undefined values skipped); throws on a non-2xx status. */
async function getApi(req, path, qs = {}) {
  const target = new URL(`${selfUrl(req)}/api/ebgs/v${apiMajor}${path}`)
  for (const [key, value] of Object.entries(qs)) {
    if (value !== undefined) target.searchParams.append(key, value)
  }
  const res = await fetch(target, { signal: AbortSignal.timeout(API_TIMEOUT_MS) })
  if (!res.ok) {
    throw new Error(`${res.status} - ${await res.text()}`)
  }
  return res.json()
}

const themeFor = (query) =>
  query.theme === 'dark' ? charts.chartTheme(true, '#121212') : charts.chartTheme(false, '#FFFFFF')

const nameOf = (kind) => (value) => FDevIDs[kind]?.[value]?.name ?? value

const TITLES = {
  influence: 'Influence',
  state: 'State',
  active: 'Active states',
  pending: 'Pending states',
  recovering: 'Recovering states',
  happiness: 'Happiness'
}

const windowText = (timeMin, timeMax) =>
  timeMin !== undefined && timeMax !== undefined
    ? `${charts.formatUtc(Number(timeMin))} – ${charts.formatUtc(Number(timeMax))}`
    : undefined

/** Draw `option` and send it as SVG or PNG; `filename` is made safe for the header. */
function send(res, query, option, height, filename) {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: WIDTH, height })
  let svg
  try {
    chart.setOption(option)
    svg = chart.renderToSVGString()
  } finally {
    chart.dispose()
  }
  const safeName = String(filename)
    .replace(/[^\w.-]+/g, '_')
    .slice(0, 150)
  if (query.format === 'svg') {
    res.set('Content-Type', 'image/svg+xml; charset=utf-8')
    // Opened directly, an SVG is a document on this origin: let it run nothing and load nothing
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Content-Disposition', `inline; filename="${safeName}.svg"`)
    return res.send(svg)
  }
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: WIDTH * PNG_SCALE },
    font: { loadSystemFonts: true, defaultFontFamily: 'Roboto' }
  })
    .render()
    .asPng()
  res.set('Content-Type', 'image/png')
  res.set('Content-Disposition', `inline; filename="${safeName}.png"`)
  res.send(png)
}

/** A faction's or system's history from the API, or 404 when there is none. */
async function history(req, kind, query) {
  const qs = { name: query.name, timeMin: query.timeMin, timeMax: query.timeMax }
  const page =
    kind === 'factions'
      ? await getApi(req, '/factions', qs)
      : await getApi(req, '/systems', { ...qs, factionDetails: 'true', factionHistory: 'true' })
  const doc = page.docs?.[0]
  if (!doc) {
    throw new HttpError(404, 'No data for this name and time window')
  }
  return doc
}

const entityChart = (kind) => async (req, res, next) => {
  try {
    const chart = req.params.chart
    // The spec lists the chart names; anything else is not a route
    if (!Object.hasOwn(TITLES, chart)) return next()
    const doc = await history(req, kind, req.query)
    const isSystem = kind === 'systems'
    const options = {
      theme: themeFor(req.query),
      width: WIDTH,
      title: { text: `${doc.name}: ${TITLES[chart]}`, subtext: windowText(req.query.timeMin, req.query.timeMax) }
    }
    const filename = `${doc.name}-${req.query.timeMin}-${req.query.timeMax}-${chart}`
    if (chart === 'influence') {
      const lines = isSystem ? charts.systemInfluence(doc) : charts.factionInfluence(doc)
      return send(res, req.query, charts.influenceOption(lines, options), 600, filename)
    }
    const now = Date.now()
    const timeline = isSystem ? charts.systemTimeline(doc, chart, now) : charts.factionTimeline(doc, chart, now)
    const label = module.exports.labelFor(chart)
    send(
      res,
      req.query,
      charts.timelineOption(timeline, label, options),
      charts.timelineHeight(timeline) +
        charts.TITLE_HEIGHT +
        charts.legendExtra(charts.timelineLegend(timeline, label), options),
      filename
    )
  } catch (err) {
    next(err)
  }
}

router.get('/factions/:chart', entityChart('factions'))
router.get('/systems/:chart', entityChart('systems'))

router.get('/tick', async (req, res, next) => {
  try {
    const ticks = await getApi(req, '/ticks', { timeMin: req.query.timeMin, timeMax: req.query.timeMax })
    if (!Array.isArray(ticks) || ticks.length === 0) {
      throw new HttpError(404, 'No ticks in this time window')
    }
    const options = {
      theme: themeFor(req.query),
      width: WIDTH,
      title: { text: 'Tick times', subtext: windowText(req.query.timeMin, req.query.timeMax) }
    }
    send(
      res,
      req.query,
      charts.tickOption(charts.tickPoints(ticks), options),
      500,
      `tick-${req.query.timeMin}-${req.query.timeMax}`
    )
  } catch (err) {
    next(err)
  }
})

module.exports = router
// Display names for timeline values, shared with the chart data tests
module.exports.labelFor = (chart) => nameOf(chart === 'happiness' ? 'happiness' : 'state')
