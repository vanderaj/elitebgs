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

// Warnings for the squadron's factions, for the home page: each system where one of them (primary,
// supported or enemy) is in Retreat, has it pending, or is under the catalogue's retreatWatch
// influence, and where an enemy is in Expansion, has it pending, or is over expansionWatch (so
// squadrons can work to stop it). How long a Retreat has lasted comes from the system's history.

import type { Faction, System } from '@/api/client'
import { catalogue } from '@/strategies/catalogue'
import { isNativeFaction } from '@/utils/native'

export type SquadronRole = 'primary' | 'supported' | 'enemy'
export type WarningStatus = 'active' | 'pending' | 'risk'

export interface SquadronWarning {
  kind: 'retreat' | 'expansion'
  role: SquadronRole
  factionId: string
  faction: string
  systemId: string
  system: string
  influence: number
  status: WarningStatus
}

/** When a Retreat was first recorded, and whether it was already on at the start of the history */
export interface RetreatSince {
  since: string
  atLeast: boolean
}

type FactionHistoryEntry = NonNullable<System['faction_history']>[number]

const ORDER: Record<WarningStatus, number> = { active: 0, pending: 1, risk: 2 }
const ROLE_ORDER: Record<SquadronRole, number> = { primary: 0, supported: 1, enemy: 2 }

function statusOf(
  states: { active: { state: string }[]; pending: { state: string }[] },
  state: string,
  near: boolean,
): WarningStatus | null {
  if (states.active.some((s) => s.state === state)) return 'active'
  if (states.pending.some((s) => s.state === state)) return 'pending'
  return near ? 'risk' : null
}

/** Each system where a squadron faction is near or in Retreat, or an enemy near or in Expansion; most pressing first */
export function squadronWarnings(
  factions: readonly { faction: Faction; role: SquadronRole }[],
  thresholds: { retreatWatch: number; expansionWatch: number } = catalogue.thresholds,
): SquadronWarning[] {
  const found: SquadronWarning[] = []
  for (const { faction, role } of factions) {
    for (const p of faction.faction_presence ?? []) {
      // 0% means it has gone
      if (p.influence <= 0) continue
      const states = { active: p.active_states, pending: p.pending_states }
      const base = {
        role,
        factionId: faction._id,
        faction: faction.name,
        systemId: p.system_id,
        system: p.system_name,
        influence: p.influence,
      }
      // A native faction can't be forced out
      if (!isNativeFaction(faction.name, p.system_name)) {
        const retreat = statusOf(states, 'retreat', p.influence < thresholds.retreatWatch)
        if (retreat) found.push({ ...base, kind: 'retreat', status: retreat })
      }
      if (role === 'enemy') {
        const expansion = statusOf(states, 'expansion', p.influence > thresholds.expansionWatch)
        if (expansion) found.push({ ...base, kind: 'expansion', status: expansion })
      }
    }
  }
  return found.sort(
    (a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
      a.kind.localeCompare(b.kind) ||
      // Lowest influence first for Retreat, highest for Expansion
      (a.kind === 'retreat' ? a.influence - b.influence : b.influence - a.influence) ||
      a.system.localeCompare(b.system),
  )
}

/** One faction's systems that share a warning, shown as one line */
export interface SquadronWarningGroup {
  kind: SquadronWarning['kind']
  status: WarningStatus
  role: SquadronRole
  factionId: string
  faction: string
  systems: SquadronWarning[]
}

// Always a line per system: a Retreat under way (with how long it has lasted) and an enemy nearing
// Expansion, where a squadron can still act
function alwaysSingle(w: SquadronWarning): boolean {
  return (w.kind === 'retreat' && w.status === 'active') || (w.kind === 'expansion' && w.status === 'risk')
}

/**
 * Collapses a faction's systems that share a warning into one group once there are `groupAt` or
 * more (a big faction can list Expansion in hundreds of systems). Order is kept: a group stands
 * where its first system would.
 */
export function groupWarnings(
  warnings: readonly SquadronWarning[],
  groupAt = 4,
): ({ single: SquadronWarning } | { group: SquadronWarningGroup })[] {
  const keyOf = (w: SquadronWarning) => `${w.factionId}:${w.kind}:${w.status}`
  const members = new Map<string, SquadronWarning[]>()
  for (const w of warnings) {
    if (!alwaysSingle(w)) members.set(keyOf(w), [...(members.get(keyOf(w)) ?? []), w])
  }
  const out: ({ single: SquadronWarning } | { group: SquadronWarningGroup })[] = []
  const placed = new Set<string>()
  for (const w of warnings) {
    const systems = alwaysSingle(w) ? [] : (members.get(keyOf(w)) ?? [])
    if (systems.length < groupAt) {
      out.push({ single: w })
      continue
    }
    if (placed.has(keyOf(w))) continue
    placed.add(keyOf(w))
    out.push({
      group: { kind: w.kind, status: w.status, role: w.role, factionId: w.factionId, faction: w.faction, systems },
    })
  }
  return out
}

/**
 * When the faction's current Retreat in a system was first recorded: the oldest of the unbroken run
 * of history entries, newest first, that list it as active. Null when no entry does.
 */
export function retreatSince(history: readonly FactionHistoryEntry[], factionId: string): RetreatSince | null {
  const own = history
    .filter((h) => h.faction_id === factionId)
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  let since: string | null = null
  let run = 0
  for (const h of own) {
    if (h.left || !h.active_states.some((s) => s.state === 'retreat')) break
    since = h.updated_at
    run++
  }
  return since ? { since, atLeast: run === own.length } : null
}

/** Whole days from `since` to `now` */
export function daysSince(since: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(since)) / 86_400_000))
}
