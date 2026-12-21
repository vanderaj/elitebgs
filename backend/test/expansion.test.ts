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

import type { SystemId } from '@elitebgs/db'

import { likelyTarget, type ExpansionTarget } from '../src/modules/bgs/expansion.ts'

function target(name: string, distance: number, flags: Partial<ExpansionTarget> = {}): ExpansionTarget {
  return {
    _id: name as SystemId,
    name,
    distance,
    factions: flags.invasion ? 7 : 5,
    invasion: false,
    retreated: false,
    extended: false,
    ...flags,
  }
}

describe('likelyTarget', () => {
  it('prefers room, then invasion, then retreated with room, then retreated and full, nearest first', () => {
    const room = target('room', 15)
    const nearerRoom = target('nearer room', 12)
    const invasion = target('invasion', 3, { invasion: true })
    const retreated = target('retreated', 2, { retreated: true })
    const retreatedFull = target('retreated full', 1, { retreated: true, invasion: true })
    expect(likelyTarget([retreatedFull, retreated, invasion, room, nearerRoom])).toBe(nearerRoom)
    expect(likelyTarget([retreatedFull, retreated, invasion])).toBe(invasion)
    expect(likelyTarget([retreatedFull, retreated])).toBe(retreated)
    expect(likelyTarget([retreatedFull])).toBe(retreatedFull)
  })

  it('looks in the extended cube only when the first finds nothing', () => {
    const far = target('far', 25, { extended: true })
    const near = target('near retreated full', 19, { retreated: true, invasion: true })
    expect(likelyTarget([far, near])).toBe(near)
    expect(likelyTarget([far])).toBe(far)
    expect(likelyTarget([])).toBeNull()
  })
})
