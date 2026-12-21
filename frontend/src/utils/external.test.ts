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
import { factionLinks, stationLinks, systemLinks } from './external'

describe('external links', () => {
  it('links systems by id64 and stations by market ID', () => {
    expect(systemLinks('10477373803')).toEqual([
      { site: 'EDSM', href: 'https://www.edsm.net/en/system?systemID64=10477373803' },
      { site: 'Inara', href: 'https://inara.cz/elite/starsystem/?search=10477373803' },
      { site: 'Spansh', href: 'https://spansh.co.uk/system/10477373803' },
    ])
    expect(stationLinks('128016640')).toEqual([
      { site: 'Inara', href: 'https://inara.cz/elite/station/?search=128016640' },
      { site: 'Spansh', href: 'https://spansh.co.uk/station/128016640' },
    ])
  })
  it('links factions to Inara by name, encoded', () => {
    expect(factionLinks('Mother Gaia')).toEqual([
      { site: 'Inara', href: 'https://inara.cz/elite/minorfaction/?search=Mother%20Gaia' },
    ])
    expect(factionLinks('Q&A <Corp>')[0]?.href).toBe('https://inara.cz/elite/minorfaction/?search=Q%26A%20%3CCorp%3E')
    expect(factionLinks('')).toEqual([])
  })
  it('gives no link without a numeric id', () => {
    expect(systemLinks(null)).toEqual([])
    expect(stationLinks(undefined)).toEqual([])
    expect(systemLinks('12/../x')).toEqual([])
  })
})
