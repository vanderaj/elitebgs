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

// What a faction's influence in a system is close to setting off, from the BGS rules in the
// Guide: Expansion over 75%, a coup over 60% (for a faction that doesn't control the system),
// Retreat under 2.5% (for a faction not native to the system), and a conflict when one faction's influence crosses another's and either of
// them owns an asset (a station, port, settlement or installation) in the system, with the kind
// of conflict their governments' ethos makes likely. A warning is left out when the faction
// already has the state it warns of.

import { likelyConflict } from '@/utils/ethos'
import { stateCategory } from '@/utils/stateCategories'

export const EXPANSION_AT = 0.75
export const COUP_AT = 0.6
export const RETREAT_BELOW = 0.025
// Only factions above about 7% can go into conflict
export const CONFLICT_MIN = 0.07
// Factions this close (2 points) are warned of: a busy day's work moves influence that much
export const CONFLICT_GAP = 0.02

export type WarningKind = 'expansion' | 'coup' | 'retreat' | 'conflict'

export interface InfluenceWarning {
  kind: WarningKind
  // Short, for the chip
  label: string
  // A sentence, for the tooltip and screen readers
  detail: string
}

export interface WarningRow {
  id: string
  name: string
  controlling: boolean
  // How many of the system's stations the faction controls, when known
  assets?: number
  influence: number
  // Native to the system (named after it): Retreat can't force it out
  native?: boolean
  // The government's game id ("democracy"), for the likely kind of conflict
  governmentId?: string
  // The main state's game id: a faction can be at war with no active states listed
  stateId?: string
  active: { state: string }[]
  pending: { state: string }[]
}

function has(row: WarningRow, test: (state: string) => boolean): boolean {
  return [...row.active, ...row.pending].some((s) => test(s.state))
}

function inConflict(row: WarningRow): boolean {
  const conflict = (state: string) => stateCategory(state).key === 'conflict'
  return (row.stateId !== undefined && conflict(row.stateId)) || has(row, conflict)
}

// The controlling faction owns an asset even when no station of its has been seen: control comes
// from assets
function ownsAsset(row: WarningRow): boolean {
  return row.controlling || (row.assets ?? 0) > 0
}

function percent(influence: number): string {
  return `${(influence * 100).toFixed(1)}%`
}

// What a conflict with the other faction would be, from their ethos, the other's named first as
// the warning names it ("likely a war: Corporate against Autocrat"), or nothing when a government
// isn't known
function conflictKind(row: WarningRow, other: WarningRow): string {
  const likely = likelyConflict(other.governmentId, row.governmentId)
  switch (likely.kind) {
    case 'unknown':
      return ''
    case 'either':
      return `, an election or a war: ${likely.reason}`
    case 'war':
      // Certain for a Criminal faction, likely otherwise (a few player factions have two ethoses)
      return likely.reason.startsWith('Criminal') ? `, a war: ${likely.reason}` : `, likely a war: ${likely.reason}`
    case 'election':
      return `, likely an election: ${likely.reason}`
  }
}

// Warnings for each row, by id. sameSystem: the rows are the factions of one system, so they can
// be compared with each other for conflicts (on a faction's page, each row is another system).
export function influenceWarnings(
  rows: readonly WarningRow[],
  { sameSystem }: { sameSystem: boolean },
): Map<string, InfluenceWarning[]> {
  const found = new Map<string, InfluenceWarning[]>()
  for (const row of rows) {
    const warnings: InfluenceWarning[] = []
    if (row.influence > EXPANSION_AT && !has(row, (s) => s === 'expansion')) {
      warnings.push({
        kind: 'expansion',
        label: 'Expansion',
        detail: `Over 75% influence (${percent(row.influence)}): can go into Expansion`,
      })
    }
    if (!row.controlling && row.influence > COUP_AT && !inConflict(row)) {
      warnings.push({
        kind: 'coup',
        label: 'Coup',
        detail: `Over 60% influence (${percent(row.influence)}) without control: starts a coup against the controlling faction`,
      })
    }
    if (!row.native && row.influence > 0 && row.influence < RETREAT_BELOW && !has(row, (s) => s === 'retreat')) {
      warnings.push({
        kind: 'retreat',
        label: 'Retreat risk',
        detail: `Under 2.5% influence (${percent(row.influence)}): goes into Retreat unless native to the system`,
      })
    }
    if (sameSystem && row.influence >= CONFLICT_MIN && !inConflict(row)) {
      const close = rows.filter(
        (other) =>
          other.id !== row.id &&
          other.influence >= CONFLICT_MIN &&
          !inConflict(other) &&
          Math.abs(other.influence - row.influence) <= CONFLICT_GAP &&
          (ownsAsset(row) || ownsAsset(other)),
      )
      if (close.length) {
        warnings.push({
          kind: 'conflict',
          label: 'Conflict risk',
          detail: `Within 2 points of ${close.map((o) => `${o.name} (${percent(o.influence)}${conflictKind(row, o)})`).join(' and ')}: a conflict starts if one crosses the other`,
        })
      }
    }
    if (warnings.length) found.set(row.id, warnings)
  }
  return found
}
