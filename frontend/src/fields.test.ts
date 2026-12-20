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
import { serviceName } from './fields'

describe('serviceName', () => {
  it('uses the game’s names, ignoring case', () => {
    expect(serviceName('UnderworldContact')).toBe('Record Cleaner')
    expect(serviceName('techBroker')).toBe('Technology Broker')
    expect(serviceName('commodities')).toBe('Commodity Market')
  })

  it('splits an unknown key into words', () => {
    expect(serviceName('newShinyThing')).toBe('New Shiny Thing')
  })
})
