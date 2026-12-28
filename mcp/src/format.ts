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

// API records as tools return them: display names in place of FDev symbols, influence as a
// percentage, and only the fields that help answer questions (no lower-case copies or sources).

import type { Faction, FactionPresence, Installation, Schemas, Station, System } from './api/client.ts'
import type { Names } from './names.ts'

type FactionConflict = Schemas['FactionConflict']
type SystemConflict = Schemas['SystemConflict']
type TrendingState = Schemas['TrendingState']
type ActiveState = Schemas['ActiveState']
type HistoryCore = Schemas['FactionHistoryCore']
type SystemHistory = Schemas['SystemHistory']

/** A fraction (0.4091) as a percentage with two decimals (40.91). */
export function percent(fraction: number | undefined): number | undefined {
  return fraction === undefined ? undefined : Math.round(fraction * 10000) / 100
}

function stateNames(names: Names, states: (ActiveState | TrendingState)[]): string[] {
  return states.map(({ state }) => names.label('state', state) ?? state)
}

/** Conflicts from one faction's side: whom it fights, over what, and the days each side has won. */
export function factionConflicts(names: Names, conflicts: FactionConflict[]) {
  return conflicts.map((c) => ({
    type: names.label('state', c.type) ?? c.type,
    status: c.status || 'ended',
    opponent: c.opponent_name,
    stake: c.stake || undefined,
    days_won: c.days_won,
  }))
}

/** Conflicts in a system, between two named factions. */
export function systemConflicts(names: Names, conflicts: SystemConflict[]) {
  return conflicts.map((c) => ({
    type: names.label('state', c.type) ?? c.type,
    status: c.status || 'ended',
    sides: [c.faction1, c.faction2].map((side) => ({
      faction: side.name,
      stake: side.stake || undefined,
      days_won: side.days_won,
    })),
  }))
}

/** The states, happiness and conflicts of a faction in one system (a presence or history entry). */
export function standing(
  names: Names,
  entry: Pick<
    HistoryCore,
    'influence' | 'happiness' | 'active_states' | 'pending_states' | 'recovering_states' | 'conflicts'
  >,
) {
  return {
    influence_percent: percent(entry.influence),
    active_states: stateNames(names, entry.active_states),
    pending_states: stateNames(names, entry.pending_states),
    recovering_states: stateNames(names, entry.recovering_states),
    happiness: names.label('happiness', entry.happiness === 'none' ? undefined : entry.happiness),
    conflicts: factionConflicts(names, entry.conflicts),
  }
}

/** A faction's presence in one system. */
export function presence(names: Names, p: FactionPresence) {
  return { system: p.system_name, ...standing(names, p), updated_at: p.updated_at }
}

/** A faction without its presence list. */
export function factionSummary(names: Names, f: Faction) {
  return {
    name: f.name,
    allegiance: names.label('superpower', f.allegiance),
    government: names.label('government', `$government_${f.government};`),
    systems: f.faction_presence?.length,
    updated_at: f.updated_at,
  }
}

/** A system's own data, without its factions. */
export function systemSummary(names: Names, s: System) {
  return {
    name: s.name,
    coordinates: { x: s.x, y: s.y, z: s.z },
    population: s.population,
    allegiance: names.label('superpower', s.allegiance),
    government: names.label('government', s.government),
    security: names.label('security', s.security),
    primary_economy: names.label('economy', s.primary_economy),
    secondary_economy: names.label('economy', s.secondary_economy),
    controlling_faction: s.controlling_minor_faction_cased || undefined,
    needs_permit: s.needs_permit,
    updated_at: s.updated_at,
  }
}

/** A system's PowerPlay values (current week only), when it has any. */
export function powerplay(s: System) {
  const p = s.powerplay
  if (!p) return undefined
  return {
    controlling_power: p.controlling_power,
    state: p.state,
    powers: p.powers,
    control_progress_percent: percent(p.control_progress),
    reinforcement: p.reinforcement,
    undermining: p.undermining,
    conflict_progress: p.conflict_progress.map((c) => ({ power: c.power, progress_percent: percent(c.progress) })),
    updated_at: p.updated_at,
  }
}

/** A station, with its services as plain names. */
export function station(names: Names, s: Station) {
  return {
    name: s.name,
    system: s.system,
    type: names.label('station', s.type),
    distance_from_star_ls: s.distance_from_star === undefined ? undefined : Math.round(s.distance_from_star),
    controlling_faction: s.controlling_minor_faction_cased || undefined,
    allegiance: names.label('superpower', s.allegiance),
    government: names.label('government', s.government),
    economy: names.label('economy', s.economy),
    services: s.services.map((service) => service.name),
    updated_at: s.updated_at,
  }
}

/** An installation (orbital, not dockable; often a conflict's stake). */
export function installation(i: Installation) {
  return {
    name: i.name,
    system: i.system,
    controlling_faction: i.controlling_minor_faction_cased,
    // conflict: a conflict's stake named it; commander: a commander set it on the website
    owner_reported_by: i.controlling_minor_faction_source,
    identified: i.identified,
    last_seen: i.last_seen,
  }
}

/** One faction history entry, for a series over time. */
export function historyPoint(names: Names, h: HistoryCore) {
  if (h.left) return { time: h.updated_at, left: true as const }
  return { time: h.updated_at, ...standing(names, h) }
}

/** One system history entry: who controlled it, and its conflicts. */
export function systemHistoryPoint(names: Names, h: SystemHistory) {
  return {
    time: h.updated_at,
    controlling_faction: h.controlling_minor_faction_cased || undefined,
    population: h.population,
    factions: h.factions.map((f) => f.name),
    conflicts: systemConflicts(names, h.conflicts),
  }
}
