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

import { describe, expect, it } from 'vitest'
import type { Faction, System } from '@/api/client'
import faction from '../../e2e/fixtures/faction.json'
import system from '../../e2e/fixtures/system.json'
import { factionRows, systemRows } from './presence'

function name(_kind: string, value: string | null | undefined) {
  return `<${value}>`
}

describe('presence rows', () => {
  it('lists a system’s factions, marking the controlling one', () => {
    const s = system.docs[0] as unknown as System
    const rows = systemRows(s, name)
    expect(rows).toHaveLength(s.factions!.length)
    expect(rows.filter((r) => r.controlling).map((r) => r.id)).toEqual([s.controlling_minor_faction_id])
    expect(rows[0]!.state).toMatch(/^<.*>$/)
    // Each faction's government and allegiance, as display names
    const first = s.factions![0]!.faction_details!
    expect(rows[0]!.government).toBe(`<${first.government}>`)
    expect(rows[0]!.allegiance).toBe(`<${first.allegiance}>`)
  })

  it('lists a faction’s systems, with control and population from the system details', () => {
    const f = faction.docs[0] as unknown as Faction
    const rows = factionRows(f, name)
    expect(rows).toHaveLength(f.faction_presence!.length)
    const carcosa = rows.find((r) => r.name === 'Carcosa')!
    expect(carcosa.population).toBeGreaterThan(0)
    expect(rows.some((r) => r.controlling)).toBe(true)
  })

  it('has no rows for a record without its presence list', () => {
    // Deliberately incomplete records: the API can leave the lists out
    const system: Partial<System> = {}
    const faction: Partial<Faction> = {}
    expect(systemRows(system as System, name)).toEqual([])
    expect(factionRows(faction as Faction, name)).toEqual([])
  })
})
