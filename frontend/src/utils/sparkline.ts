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

// Sparklines of influence in the presence tables: each row's line from the history charts'
// window, drawn small. Pure functions, so the drawing is tested without a browser.

import type { Line } from '@charts'

/** The influence lines the history charts loaded, and their window, for the tables */
export interface InfluenceLines {
  lines: Line[]
  timeMin: number
  timeMax: number
  /** "over the last 10 days" or "from <date> to <date>" */
  period: string
}

export interface Sparkline {
  /** An SVG path in a width × height box; a gap where the faction was gone */
  path: string
  /** The last point, marked with a dot */
  end: { x: number; y: number }
  /** First and last influence in the window, in percent */
  first: number
  last: number
}

// A line's own range is stretched to at least this many points, so a wobble of a tenth of a
// point doesn't look like a landslide
const MIN_SPAN = 5

function round(n: number): number {
  return Math.round(n * 10) / 10
}

/** The sparkline of one line, or null when it has no values. The last value runs on to timeMax. */
export function sparkline(
  points: Line['points'],
  { timeMin, timeMax, width, height }: { timeMin: number; timeMax: number; width: number; height: number },
): Sparkline | null {
  const values = points.flatMap(([, v]) => (v === null ? [] : [v]))
  const first = values[0]
  const last = values.at(-1)
  if (first === undefined || last === undefined) return null
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const mid = (lo + hi) / 2
  const span = Math.max(hi - lo, MIN_SPAN)
  const bottom = mid - span / 2
  // A pixel inside the box at top and bottom, so the stroke isn't cut off
  const pad = 2
  const x = (t: number) =>
    round(((Math.min(Math.max(t, timeMin), timeMax) - timeMin) / (timeMax - timeMin || 1)) * width)
  const y = (v: number) => round(pad + (1 - (v - bottom) / span) * (height - 2 * pad))

  const parts: string[] = []
  let drawing = false
  let lastPoint = { x: 0, y: 0 }
  for (const [t, v] of points) {
    if (v === null) {
      drawing = false
      continue
    }
    lastPoint = { x: x(t), y: y(v) }
    parts.push(`${drawing ? 'L' : 'M'}${String(lastPoint.x)} ${String(lastPoint.y)}`)
    drawing = true
  }
  // Influence holds until the next update: carry the last value to the end of the window
  const lastValue = points.at(-1)?.[1]
  if (lastValue !== null && lastValue !== undefined && lastPoint.x < width) {
    lastPoint = { x: width, y: lastPoint.y }
    parts.push(`L${String(width)} ${String(lastPoint.y)}`)
  }
  return { path: parts.join(' '), end: lastPoint, first, last }
}

/** What the sparkline shows, in words, for screen readers */
export function sparklineSummary(line: Pick<Sparkline, 'first' | 'last'>, period: string): string {
  const pct = (v: number) => `${v.toFixed(1)}%`
  const diff = line.last - line.first
  if (Math.abs(diff) < 0.05) return `Steady at ${pct(line.last)} ${period}`
  return `${diff > 0 ? 'Up' : 'Down'} from ${pct(line.first)} to ${pct(line.last)} ${period}`
}
