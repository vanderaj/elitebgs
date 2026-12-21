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

// What the last tick did to a faction's influence in each of its systems (upstream #145).

/** The change at the last tick, or why there is none */
export type TickChange =
  | { kind: 'change'; points: number }
  // No data received since the tick: the current value is from before it
  | { kind: 'stale' }
  // Nothing known from before the tick (or no tick known)
  | { kind: 'unknown' }

interface Presence {
  system_id: string
  influence: number
  updated_at: string
}

interface Entry {
  system_id: string
  influence: number
  updated_at: string
}

/**
 * For each system the faction is in: its current influence minus the last value received
 * before `tick`, in percentage points (influence is a fraction, 0.123 = 12.3%).
 */
export const tickChanges = (
  presence: readonly Presence[],
  historyBeforeTick: readonly Entry[],
  tick: string | undefined,
): Map<string, TickChange> => {
  const changes = new Map<string, TickChange>()
  const tickMs = tick === undefined ? Number.NaN : Date.parse(tick)
  // The last entry before the tick, per system
  const before = new Map<string, Entry>()
  for (const entry of historyBeforeTick) {
    const time = Date.parse(entry.updated_at)
    if (!(time < tickMs)) continue
    const known = before.get(entry.system_id)
    if (!known || time > Date.parse(known.updated_at)) before.set(entry.system_id, entry)
  }
  for (const p of presence) {
    if (Number.isNaN(tickMs)) changes.set(p.system_id, { kind: 'unknown' })
    else if (Date.parse(p.updated_at) < tickMs) changes.set(p.system_id, { kind: 'stale' })
    else {
      const previous = before.get(p.system_id)
      changes.set(
        p.system_id,
        previous
          ? { kind: 'change', points: Math.round((p.influence - previous.influence) * 10_000) / 100 }
          : { kind: 'unknown' },
      )
    }
  }
  return changes
}

/** How a change reads: "up 1.20 points", "no change", "not updated since the tick", ... */
export const describeChange = (change: TickChange | undefined): string => {
  if (!change || change.kind === 'unknown') return 'no earlier data'
  if (change.kind === 'stale') return 'not updated since the tick'
  if (change.points === 0) return 'no change'
  return `${change.points > 0 ? 'up' : 'down'} ${Math.abs(change.points).toFixed(2)} points`
}
