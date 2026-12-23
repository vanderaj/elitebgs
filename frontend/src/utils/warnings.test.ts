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
import { influenceWarnings, type WarningRow } from './warnings'

function row(id: string, influence: number, extra: Partial<WarningRow> = {}): WarningRow {
  return { id, name: id, controlling: false, influence, active: [], pending: [], ...extra }
}

function kinds(rows: WarningRow[], sameSystem = true) {
  const found = influenceWarnings(rows, { sameSystem })
  return Object.fromEntries(rows.map((r) => [r.id, (found.get(r.id) ?? []).map((w) => w.kind)]))
}

describe('influenceWarnings', () => {
  it('warns of Expansion over 75%, unless already expanding', () => {
    expect(kinds([row('A', 0.76, { controlling: true }), row('B', 0.24)])).toEqual({ A: ['expansion'], B: [] })
    expect(kinds([row('A', 0.8, { controlling: true, pending: [{ state: 'expansion' }] })])).toEqual({ A: [] })
  })

  it('warns of a coup over 60% only for a faction that doesn’t control the system', () => {
    expect(kinds([row('A', 0.61), row('B', 0.39, { controlling: true })]).A).toEqual(['coup'])
    expect(kinds([row('A', 0.61, { controlling: true })]).A).toEqual([])
  })

  it('warns of Retreat under 2.5%, unless already retreating', () => {
    expect(kinds([row('A', 0.02)], false)).toEqual({ A: ['retreat'] })
    expect(kinds([row('A', 0.02, { active: [{ state: 'retreat' }] })], false)).toEqual({ A: [] })
    // 0 means it has gone, and 2.5% exactly is safe
    expect(kinds([row('A', 0), row('B', 0.025)], false)).toEqual({ A: [], B: [] })
    // A native faction can't be forced out
    expect(kinds([row('A', 0.01, { native: true })], false)).toEqual({ A: [] })
  })

  it('warns of a conflict between factions above 7% within 2 points, not already in one', () => {
    const rows = [row('A', 0.3, { assets: 1 }), row('B', 0.29), row('C', 0.28), row('D', 0.06), row('E', 0.05)]
    expect(kinds(rows)).toEqual({ A: ['conflict'], B: ['conflict'], C: ['conflict'], D: [], E: [] })
    const detail = influenceWarnings(rows, { sameSystem: true }).get('B')![0]!.detail
    // B and C are close too, but neither owns an asset
    expect(detail).toBe('Within 2 points of A (30.0%): a conflict starts if one crosses the other')
    // Neither owns an asset: crossing doesn't start a conflict
    expect(kinds([row('A', 0.3), row('B', 0.29)])).toEqual({ A: [], B: [] })
    // The controlling faction owns an asset, even with no station of its seen
    expect(kinds([row('A', 0.3, { controlling: true }), row('B', 0.29)])).toEqual({ A: ['conflict'], B: ['conflict'] })
    expect(kinds([row('A', 0.3, { assets: 0 }), row('B', 0.29, { assets: 2 })])).toEqual({
      A: ['conflict'],
      B: ['conflict'],
    })
    const atWar = [row('A', 0.3, { active: [{ state: 'war' }] }), row('B', 0.3, { active: [{ state: 'war' }] })]
    expect(kinds(atWar)).toEqual({ A: [], B: [] })
    // At war by its main state, with no active states listed
    expect(kinds([row('A', 0.3, { stateId: 'war' }), row('B', 0.29, { assets: 1 })])).toEqual({ A: [], B: [] })
  })

  it('says which kind of conflict the factions’ ethos makes likely', () => {
    function detail(a: string | undefined, b: string | undefined): string {
      const rows = [
        row('A', 0.3, { assets: 1, ...(a ? { governmentId: a } : {}) }),
        row('B', 0.29, { ...(b ? { governmentId: b } : {}) }),
      ]
      return influenceWarnings(rows, { sameSystem: true }).get('B')![0]!.detail
    }
    expect(detail('democracy', 'cooperative')).toBe(
      'Within 2 points of A (30.0%, likely an election: both Social): a conflict starts if one crosses the other',
    )
    expect(detail('corporate', 'feudal')).toContain('(30.0%, likely a war: Corporate against Autocrat)')
    expect(detail('anarchy', 'democracy')).toContain('(30.0%, a war: Criminal factions always go to war)')
    expect(detail('theocracy', 'democracy')).toContain(', an election or a war: a Theocracy can be')
    expect(detail(undefined, 'democracy')).toContain('(30.0%):')
  })

  it('compares rows only when they are one system’s factions', () => {
    expect(kinds([row('Sol', 0.3), row('Lave', 0.3)], false)).toEqual({ Sol: [], Lave: [] })
  })
})
