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

// Formatting for background simulation values

const percent = new Intl.NumberFormat('en-GB', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en-GB')
const lightSeconds = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })

// 0.727365 -> "72.74%"
export function formatInfluence(influence: number): string {
  return percent.format(influence)
}

// 7412624187 -> "7,412,624,187"
export function formatCount(value: number): string {
  return whole.format(value)
}

// (1, 'system') -> "1 system", (2, 'system') -> "2 systems"
export function countOf(value: number, noun: string): string {
  return `${formatCount(value)} ${value === 1 ? noun : `${noun}s`}`
}

// 1086.6 -> "1,087 ls"
export function formatDistance(ls: number): string {
  return `${lightSeconds.format(ls)} ls`
}

export type Trend = 'up' | 'down' | 'steady'

// The game reports a pending or recovering state's trend as a signed number
export function trendOf(trend: number): Trend {
  return trend > 0 ? 'up' : trend < 0 ? 'down' : 'steady'
}

export const TREND_LABEL: Record<Trend, string> = {
  up: 'trending up',
  down: 'trending down',
  steady: 'no trend',
}

const relative = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' })
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
]

// "3 hours ago", "yesterday", "just now"
export function formatAgo(iso: string, now = Date.now()): string {
  const diff = Date.parse(iso) - now
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return relative.format(Math.round(diff / ms), unit)
  }
  return 'just now'
}

// Whether a record was updated after the latest tick, i.e. shows the current BGS state
export function isSinceTick(updatedAt: string, tickTime: string | undefined): boolean | undefined {
  return tickTime === undefined ? undefined : Date.parse(updatedAt) > Date.parse(tickTime)
}
