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

// What the last tick did to what a user monitors, for the home page: influence moves, new pending
// states, conflicts and warnings. Monitored factions and systems are both turned into
// observations (one faction in one system, now and before the tick) and summed up together.

import type { ActiveState, Faction, System, TrendingState } from '@/api/client'
import { isNativeFaction } from '@/utils/native'
import { type InfluenceWarning, influenceWarnings } from '@/utils/warnings'

type HistoryEntry = NonNullable<Faction['history']>[number]

/** One faction in one system: its values now, and its last record before the tick */
export interface Observation {
  factionId: string
  faction: string
  systemId: string
  system: string
  // Unknown from a faction's own records (they don't say who controls the system)
  controlling?: boolean
  // How many of the system's stations it controls; known from a system's records only
  assets?: number
  influence: number
  updatedAt: string
  state: string
  active: ActiveState[]
  pending: TrendingState[]
  before?: { influence: number; pending: string[] }
}

export interface ConflictSide {
  id: string | null
  name: string
  // Unknown for the opponent when seen from one faction's records
  daysWon?: number
}

export interface ConflictItem {
  systemId: string
  system: string
  type: string
  status: string
  stake: string
  sides: [ConflictSide, ConflictSide]
}

export interface TickDigest {
  // Since the tick, never 0, from the biggest fall to the biggest rise
  moves: { observation: Observation; points: number }[]
  newPending: { observation: Observation; states: TrendingState[] }[]
  conflicts: ConflictItem[]
  warnings: { observation: Observation; warning: InfluenceWarning }[]
  // How many of the systems seen have been updated since the tick, of all of them
  updated: number
  total: number
}

/** The last entry before `tickMs` for each system, from a faction's history */
function lastBefore(entries: readonly HistoryEntry[], tickMs: number): Map<string, HistoryEntry> {
  const last = new Map<string, HistoryEntry>()
  for (const entry of entries) {
    const time = Date.parse(entry.updated_at)
    if (!(time < tickMs)) continue
    const known = last.get(entry.system_id)
    if (!known || time > Date.parse(known.updated_at)) last.set(entry.system_id, entry)
  }
  return last
}

function beforeOf(entry: HistoryEntry | undefined) {
  return entry && !entry.left
    ? { influence: entry.influence, pending: entry.pending_states.map((s) => s.state) }
    : undefined
}

/** A monitored faction, with its history from before the tick */
export function factionObservations(
  faction: Faction,
  historyBeforeTick: readonly HistoryEntry[],
  tick: string,
): { observations: Observation[]; conflicts: ConflictItem[] } {
  const before = lastBefore(historyBeforeTick, Date.parse(tick))
  const observations: Observation[] = []
  const conflicts: ConflictItem[] = []
  for (const p of faction.faction_presence ?? []) {
    observations.push({
      factionId: faction._id,
      faction: faction.name,
      systemId: p.system_id,
      system: p.system_name,
      influence: p.influence,
      updatedAt: p.updated_at,
      state: p.state,
      active: p.active_states,
      pending: p.pending_states,
      before: beforeOf(before.get(p.system_id)),
    })
    for (const c of p.conflicts) {
      if (c.status !== 'active' && c.status !== 'pending') continue
      conflicts.push({
        systemId: p.system_id,
        system: p.system_name,
        type: c.type,
        status: c.status,
        stake: c.stake,
        sides: [
          { id: faction._id, name: faction.name, daysWon: c.days_won },
          { id: c.opponent_faction_id, name: c.opponent_name },
        ],
      })
    }
  }
  return { observations, conflicts }
}

/** A monitored system, fetched with factionDetails and its faction history from before the tick */
export function systemObservations(
  system: System,
  tick: string,
): { observations: Observation[]; conflicts: ConflictItem[] } {
  const tickMs = Date.parse(tick)
  const history = system.faction_history ?? []
  const observations: Observation[] = []
  for (const f of system.factions ?? []) {
    const p = f.faction_details?.faction_presence
    if (!p) continue
    const own = history.filter((h) => h.faction_id === f.faction_id && Date.parse(h.updated_at) < tickMs)
    const last = own.reduce<(typeof own)[number] | undefined>(
      (latest, h) => (!latest || Date.parse(h.updated_at) > Date.parse(latest.updated_at) ? h : latest),
      undefined,
    )
    observations.push({
      factionId: f.faction_id,
      faction: f.name,
      systemId: system._id,
      system: system.name,
      controlling: f.faction_id === system.controlling_minor_faction_id,
      ...(f.assets === undefined ? {} : { assets: f.assets }),
      influence: p.influence,
      updatedAt: p.updated_at,
      state: p.state,
      active: p.active_states,
      pending: p.pending_states,
      before:
        last && !last.left
          ? { influence: last.influence, pending: last.pending_states.map((s) => s.state) }
          : undefined,
    })
  }
  const conflicts = (system.conflicts ?? [])
    .filter((c) => c.status === 'active' || c.status === 'pending')
    .map((c): ConflictItem => ({
      systemId: system._id,
      system: system.name,
      type: c.type,
      status: c.status,
      stake: c.faction1.stake || c.faction2.stake,
      sides: [
        { id: c.faction1.faction_id, name: c.faction1.name, daysWon: c.faction1.days_won },
        { id: c.faction2.faction_id, name: c.faction2.name, daysWon: c.faction2.days_won },
      ],
    }))
  return { observations, conflicts }
}

function points(now: number, before: number): number {
  return Math.round((now - before) * 10_000) / 100
}

/** Sums up observations and conflicts from any mix of monitored factions and systems */
export function tickDigest(
  parts: readonly { observations: Observation[]; conflicts: ConflictItem[] }[],
  tick: string,
): TickDigest {
  const tickMs = Date.parse(tick)
  // One observation per faction and system: a system's own records know who controls it
  const byKey = new Map<string, Observation>()
  for (const o of parts.flatMap((p) => p.observations)) {
    const key = `${o.factionId}:${o.systemId}`
    const known = byKey.get(key)
    if (!known || (known.controlling === undefined && o.controlling !== undefined)) byKey.set(key, o)
  }
  const observations = [...byKey.values()]
  const fresh = observations.filter((o) => Date.parse(o.updatedAt) >= tickMs)

  const moves = fresh
    .flatMap((o) => (o.before ? [{ observation: o, points: points(o.influence, o.before.influence) }] : []))
    .filter((m) => m.points !== 0)
    .sort((a, b) => a.points - b.points || a.observation.system.localeCompare(b.observation.system))

  const newPending = fresh.flatMap((o) => {
    if (!o.before) return []
    const was = new Set(o.before.pending)
    const states = o.pending.filter((s) => !was.has(s.state))
    return states.length ? [{ observation: o, states }] : []
  })

  // One per system and pair of factions; prefer the one that knows both sides' days won
  const conflictByKey = new Map<string, ConflictItem>()
  for (const c of parts.flatMap((p) => p.conflicts)) {
    const key = `${c.systemId}:${[c.sides[0].name, c.sides[1].name]
      .map((n) => n.toLowerCase())
      .sort()
      .join('|')}`
    const known = conflictByKey.get(key)
    if (!known || (known.sides[1].daysWon === undefined && c.sides[1].daysWon !== undefined)) conflictByKey.set(key, c)
  }
  const conflicts = [...conflictByKey.values()].sort(
    (a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1) || a.system.localeCompare(b.system),
  )

  // Warnings compare a system's factions with each other only when all of them are known
  const bySystem = new Map<string, Observation[]>()
  for (const o of observations) bySystem.set(o.systemId, [...(bySystem.get(o.systemId) ?? []), o])
  const warnings: TickDigest['warnings'] = []
  for (const group of bySystem.values()) {
    const whole = group.every((o) => o.controlling !== undefined)
    const rows = group.map((o) => ({
      id: o.factionId,
      name: o.faction,
      // Not known: treat as controlling, so a faction's own records never raise a false coup
      controlling: o.controlling ?? true,
      ...(o.assets === undefined ? {} : { assets: o.assets }),
      native: isNativeFaction(o.faction, o.system),
      influence: o.influence,
      stateId: o.state,
      active: o.active,
      pending: o.pending,
    }))
    const found = influenceWarnings(rows, { sameSystem: whole })
    for (const o of group) {
      for (const warning of found.get(o.factionId) ?? []) warnings.push({ observation: o, warning })
    }
  }
  warnings.sort((a, b) => a.observation.system.localeCompare(b.observation.system))

  const systemsOf = (list: Observation[]) => new Set(list.map((o) => o.systemId)).size
  return { moves, newPending, conflicts, warnings, updated: systemsOf(fresh), total: systemsOf(observations) }
}
