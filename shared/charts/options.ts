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

// ECharts options for the charts, from the data in series.ts. The website and the backend's
// renderer use the same options; only the theme colours and sizes come from the caller.
// Plain objects (no ECharts import), so this module has no dependencies.

import type { Line, Timeline } from './series.ts'

export interface ChartTheme {
  text: string
  muted: string
  grid: string
  background: string
  palette: string[]
}

export interface ChartOptions {
  theme: ChartTheme
  // Off when the user prefers reduced motion, and for server rendering
  animation?: boolean
  // For a chart that stands alone (the backend's images): what it shows, and when
  title?: { text: string; subtext?: string }
  // For an image, its width in pixels. An image can't page through a legend, so the legend
  // wraps onto as many lines as it needs instead, and the plot moves down to make room.
  width?: number
  // The time window asked for, in ms: the time axis spans all of it, so a chart whose data
  // starts late shows the empty days before it rather than stretching the data across the plot
  window?: { min: number; max: number }
}

// Room above the plot: the legend, and the title (with the time window under it) when there is one
export const TITLE_HEIGHT = 68
const LEGEND_GAP = 24
const LEGEND_LINE = 38

// How many lines a wrapped legend of these names takes. Text is measured as the server does,
// generously (0.6 em a character at 12 px), plus the symbol and the gaps.
function legendLines(names: string[], width: number): number {
  const available = width - 10
  let lines = 1
  let used = 0
  for (const name of names) {
    const item = 25 + 5 + name.length * 12 * 0.6
    if (used > 0 && used + LEGEND_GAP + item > available) {
      lines += 1
      used = item
    } else {
      used += (used > 0 ? LEGEND_GAP : 0) + item
    }
  }
  return lines
}

// Extra height an image's wrapped legend needs beyond its first line
export function legendExtra(names: string[], options: ChartOptions): number {
  return options.width ? (legendLines(names, options.width) - 1) * LEGEND_LINE : 0
}

function top(options: ChartOptions, plot: number, names: string[] = []) {
  return plot + (options.title ? TITLE_HEIGHT : 0) + legendExtra(names, options)
}

// Names in tooltips come from players' data: tooltips are HTML, so escape them
export function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  )
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "15 Dec 2026, 03:20 UTC": the game runs on UTC
export function formatUtc(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`
}

export function formatTimeOfDay(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

function base({ theme, animation = false, title, width }: ChartOptions) {
  return {
    ...(title && {
      title: {
        ...title,
        left: 'center',
        textStyle: { color: theme.text, fontSize: 18, fontWeight: 500 as const },
        subtextStyle: { color: theme.muted },
      },
    }),
    animation,
    useUTC: true,
    backgroundColor: theme.background,
    color: theme.palette,
    textStyle: { color: theme.text, fontFamily: 'Roboto, sans-serif' },
    aria: { enabled: true },
    legend: {
      type: width ? ('plain' as const) : ('scroll' as const),
      top: title ? TITLE_HEIGHT : 0,
      itemGap: LEGEND_GAP,
      textStyle: { color: theme.text },
      pageTextStyle: { color: theme.text },
    },
    tooltip: { confine: true },
  }
}

function timeAxis(theme: ChartTheme, window?: { min: number; max: number }) {
  return {
    type: 'time' as const,
    ...(window && { min: window.min, max: window.max }),
    axisLabel: { color: theme.muted, hideOverlap: true },
    axisLine: { lineStyle: { color: theme.grid } },
    splitLine: { show: true, lineStyle: { color: theme.grid, opacity: 0.5 } },
  }
}

// Influence over time: one line per faction or system, gaps where it was absent
export function influenceOption(lines: Line[], options: ChartOptions) {
  const { theme } = options
  const common = base(options)
  return {
    ...common,
    tooltip: {
      ...common.tooltip,
      trigger: 'axis' as const,
      formatter: (params: unknown) => {
        const items = (Array.isArray(params) ? params : [params]) as {
          seriesName: string
          marker: string
          value: [number, number | null]
        }[]
        const time = items[0]?.value[0]
        const rows = items
          .filter((i) => i.value[1] !== null)
          .sort((a, b) => (b.value[1] ?? 0) - (a.value[1] ?? 0))
          .map((i) => `${i.marker}${escapeHtml(i.seriesName)}: <b>${(i.value[1] ?? 0).toFixed(2)}%</b>`)
        return [time === undefined ? '' : formatUtc(time), ...rows].join('<br>')
      },
    },
    grid: {
      left: 8,
      right: 16,
      top: top(
        options,
        64,
        lines.map((line) => line.name),
      ),
      bottom: 8,
      containLabel: true,
    },
    xAxis: timeAxis(theme, options.window),
    yAxis: {
      type: 'value' as const,
      name: 'Influence',
      nameTextStyle: { color: theme.muted },
      axisLabel: { color: theme.muted, formatter: '{value}%' },
      splitLine: { lineStyle: { color: theme.grid, opacity: 0.5 } },
    },
    series: lines.map((line) => ({
      type: 'line' as const,
      name: line.name,
      data: line.points,
      connectNulls: false,
      symbolSize: 5,
      emphasis: { focus: 'series' as const },
    })),
  }
}

// Height for a timeline: a band per row, taller for rows with several lanes
export function timelineHeight(timeline: Timeline): number {
  return 90 + timeline.rows.reduce((sum, row) => sum + 14 + 16 * (timeline.lanes[row] ?? 1), 0)
}

interface RenderApi {
  value: (dimension: number) => number
  coord: (point: [number, number]) => [number, number]
  size: (span: [number, number]) => [number, number]
  style: () => Record<string, unknown>
}

// The legend of a timeline: the display names of its values, in order
export function timelineLegend(timeline: Timeline, label: (value: string) => string): string[] {
  return [...new Set(timeline.periods.map((p) => p.value))].map(label).sort((a, b) => a.localeCompare(b))
}

// Periods (states or happiness) as bars along time, one series per value so the legend shows
// each value's colour. label names a value (game names come from the caller).
export function timelineOption(
  timeline: Timeline,
  label: (value: string) => string,
  options: ChartOptions & { labelWidth?: number },
) {
  const { theme } = options
  const common = base(options)
  const values = [...new Set(timeline.periods.map((p) => p.value))].sort((a, b) => label(a).localeCompare(label(b)))
  const rowIndex = new Map(timeline.rows.map((row, i) => [row, i]))
  return {
    ...common,
    tooltip: {
      ...common.tooltip,
      trigger: 'item' as const,
      formatter: (params: unknown) => {
        const { seriesName, marker, value } = params as {
          seriesName: string
          marker: string
          value: [number, number, number, number, number]
        }
        const row = timeline.rows[value[0]] ?? ''
        return `${escapeHtml(row)}<br>${marker}<b>${escapeHtml(seriesName)}</b><br>${formatUtc(value[1])} – ${formatUtc(value[2])}`
      },
    },
    grid: { left: 8, right: 16, top: top(options, 48, timelineLegend(timeline, label)), bottom: 8, containLabel: true },
    xAxis: timeAxis(theme, options.window),
    yAxis: {
      type: 'category' as const,
      data: timeline.rows,
      inverse: true,
      axisLabel: { color: theme.text, width: options.labelWidth ?? 180, overflow: 'truncate' as const },
      axisLine: { lineStyle: { color: theme.grid } },
      splitLine: { show: true, lineStyle: { color: theme.grid, opacity: 0.5 } },
    },
    series: values.map((value) => ({
      type: 'custom' as const,
      name: label(value),
      clip: true,
      encode: { x: [1, 2], y: 0 },
      data: timeline.periods
        .filter((p) => p.value === value)
        .map((p) => [rowIndex.get(p.row) ?? 0, p.start, p.end, p.lane, timeline.lanes[p.row] ?? 1]),
      renderItem: (_params: unknown, api: RenderApi) => {
        const row = api.value(0)
        const [x0, y] = api.coord([api.value(1), row])
        const [x1] = api.coord([api.value(2), row])
        const band = api.size([0, 1])[1] * 0.8
        const lanes = api.value(4)
        const height = band / lanes
        return {
          type: 'rect',
          shape: { x: x0, y: y - band / 2 + api.value(3) * height, width: Math.max(x1 - x0, 2), height: height - 1 },
          style: api.style(),
        }
      },
    })),
  }
}

const DAY = 24 * 60 * 60 * 1000

// When each tick happened: the date along, the time of day (UTC) up
export function tickOption(points: [number, number][], options: ChartOptions) {
  const { theme } = options
  const common = base(options)
  return {
    ...common,
    legend: { show: false },
    tooltip: {
      ...common.tooltip,
      trigger: 'item' as const,
      formatter: (params: unknown) => `Tick: <b>${formatUtc((params as { value: [number, number] }).value[0])}</b>`,
    },
    grid: { left: 8, right: 16, top: top(options, 24), bottom: 8, containLabel: true },
    xAxis: timeAxis(theme, options.window),
    yAxis: {
      type: 'value' as const,
      name: 'Time (UTC)',
      nameTextStyle: { color: theme.muted },
      min: 0,
      max: DAY,
      interval: DAY / 6,
      // The top of the axis is the end of the day
      axisLabel: { color: theme.muted, formatter: (ms: number) => (ms >= DAY ? '24:00' : formatTimeOfDay(ms)) },
      splitLine: { lineStyle: { color: theme.grid, opacity: 0.5 } },
    },
    series: [{ type: 'line' as const, name: 'Tick', data: points, symbolSize: 6 }],
  }
}
