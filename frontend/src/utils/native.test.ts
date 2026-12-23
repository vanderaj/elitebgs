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
import { isNativeFaction } from './native'

describe('isNativeFaction', () => {
  it('counts a faction named after the system as native, ignoring case', () => {
    expect(isNativeFaction('Uniting Arque', 'Arque')).toBe(true)
    expect(isNativeFaction('Macrath Science and Research', 'Macrath')).toBe(true)
    expect(isNativeFaction('LHS 3447 Partners', 'lhs 3447')).toBe(true)
    expect(isNativeFaction('Bureau of HIP 14922', 'HIP 14922')).toBe(true)
  })

  it('matches whole words only', () => {
    expect(isNativeFaction('Solaris Industries', 'Sol')).toBe(false)
    expect(isNativeFaction('LHS 34470 Partners', 'LHS 3447')).toBe(false)
    expect(isNativeFaction('Ma Hedong Group', 'Ma')).toBe(true)
  })

  it('knows the natives named otherwise', () => {
    expect(isNativeFaction('The Nameless', 'Carcosa')).toBe(true)
    expect(isNativeFaction('The Nameless', 'Hyades Sector')).toBe(false)
  })

  it('counts other factions as able to retreat', () => {
    expect(isNativeFaction('The Dark Wheel', 'Arque')).toBe(false)
    expect(isNativeFaction('', 'Arque')).toBe(false)
  })
})
