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

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fallbackName, useGameNamesStore } from './gameNames'

const ids = {
  state: { boom: { name: 'Boom' }, civilwar: { name: 'Civil War' } },
  superpower: { federation: { name: 'Federation' } },
  economy: { '$economy_agri;': { name: 'Agriculture' } },
  government: { '$government_democracy;': { name: 'Democracy' } },
  security: { '$galaxy_map_security_medium_criminal;': { name: 'Medium Criminal' } },
  station: { dodec: { name: 'Dodec Starport' } },
  happiness: { '$faction_happinessband2;': { name: 'Happy' } },
}
function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

describe('game names', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => vi.unstubAllGlobals())

  it('names symbols, and factions’ bare government words', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(ids))),
    )
    const names = useGameNamesStore()
    await names.load()
    expect(names.name('government', '$government_democracy;')).toBe('Democracy')
    expect(names.name('government', 'democracy')).toBe('Democracy')
    expect(names.name('security', '$galaxy_map_security_medium_criminal;')).toBe('Medium Criminal')
    expect(names.name('state', 'civilwar')).toBe('Civil War')
    expect(names.name('station', 'Dodec')).toBe('Dodec Starport')
    expect(names.name('state', '')).toBe('')
  })

  it('tidies a symbol it has no name for', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(ids))),
    )
    const names = useGameNamesStore()
    await names.load()
    expect(names.name('economy', '$economy_hightech;')).toBe('Hightech')
    expect(fallbackName('civil war')).toBe('Civil War')
  })

  it('loads once, and again after a failure', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(json(ids))
    vi.stubGlobal('fetch', fetchMock)
    const names = useGameNamesStore()
    await names.load()
    expect(names.name('state', 'boom')).toBe('Boom')
    await Promise.all([names.load(), names.load()])
    await names.load()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(names.ids?.state.civilwar?.name).toBe('Civil War')
  })
})
