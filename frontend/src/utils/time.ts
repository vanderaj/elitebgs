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

const utcTime = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})

// Game time is UTC: "14:05"
export const formatUtcTime = (iso: string): string => utcTime.format(new Date(iso))

const utcDateTime = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})

// "19 Dec 2026, 14:05", in game time (UTC)
export const formatUtcDateTime = (iso: string): string => utcDateTime.format(new Date(iso))

// The same moment in the reader's own time zone and locale
export const formatLocalDateTime = (iso: string, locale?: string, timeZone?: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso))

const DAY = 86_400_000

// A UTC calendar date as an <input type="date"> value: "2026-12-19"
export const toDateInput = (time: number): string => new Date(time).toISOString().slice(0, 10)

// The milliseconds covered by a range of UTC calendar dates (both days whole), never past now.
// Dates given in the wrong order are swapped.
export const utcDayRange = (from: string, to: string, now = Date.now()): { timeMin: number; timeMax: number } => {
  const [start, end] = [Date.parse(`${from}T00:00:00Z`), Date.parse(`${to}T00:00:00Z`)].sort((a, b) => a - b) as [
    number,
    number,
  ]
  return { timeMin: start, timeMax: Math.min(end + DAY - 1, now) }
}
