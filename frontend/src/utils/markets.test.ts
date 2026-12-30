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
import { chartTheme } from '@charts'
import {
  blackMarketQuery,
  DEFAULT_MAX_AGE,
  formatCredits,
  formatLightYears,
  groupLabel,
  illegalList,
  listQuery,
  parseView,
  priceRangeOption,
  statsQuery,
  viewQuery,
} from './markets'

describe('parseView', () => {
  it('gives the defaults for an empty address', () => {
    expect(parseView({})).toEqual({
      commodity: null,
      side: 'demand',
      cargo: 'illegal',
      groupBy: 'security',
      maxAge: DEFAULT_MAX_AGE,
      economy: [],
      minStrength: null,
      state: [],
      government: [],
      security: [],
      stationType: [],
      origin: null,
      minPopulation: null,
      maxPopulation: null,
      nearSystem: null,
      maxDistance: 50,
      sort: 'price',
    })
  })

  it('reads every filter, and drops what is malformed', () => {
    const view = parseView({
      commodity: 'agronomictreatment',
      side: 'supply',
      groupBy: 'nonsense',
      maxAge: '45',
      economy: ['$economy_agri;', '$economy_agri;'],
      minStrength: '2',
      state: 'boom',
      security: ['high', 'criminal'],
      stationType: ['orbis', 'carrier'],
      origin: 'colonised',
      minPopulation: '-5',
      maxPopulation: '1000000',
      nearSystem: '  Sol ',
      maxDistance: '20',
      sort: 'distance',
    })
    expect(view).toMatchObject({
      commodity: 'agronomictreatment',
      side: 'supply',
      groupBy: 'security',
      maxAge: DEFAULT_MAX_AGE,
      economy: ['$economy_agri;'],
      minStrength: 2,
      state: ['boom'],
      security: ['high'],
      stationType: ['orbis'],
      origin: 'colonised',
      minPopulation: null,
      maxPopulation: 1000000,
      nearSystem: 'Sol',
      maxDistance: 20,
      sort: 'distance',
    })
  })

  it('refuses a commodity that is not a symbol', () => {
    expect(parseView({ commodity: 'Agronomic Treatment' }).commodity).toBeNull()
  })
})

describe('viewQuery', () => {
  it('round-trips through the address, leaving defaults out', () => {
    const view = parseView({ commodity: 'gold', economy: '$economy_refinery;', minStrength: '2', nearSystem: 'Sol' })
    expect(viewQuery(view)).toEqual({
      commodity: 'gold',
      economy: ['$economy_refinery;'],
      minStrength: '2',
      nearSystem: 'Sol',
    })
    expect(parseView(viewQuery(view) as Record<string, string>)).toEqual(view)
  })

  it('drops a strength without exactly one economy, and distance without a system', () => {
    const view = parseView({ commodity: 'gold', minStrength: '2', sort: 'distance', maxDistance: '20' })
    expect(viewQuery(view)).toEqual({ commodity: 'gold' })
  })
})

describe('the API requests', () => {
  it('wait for a commodity', () => {
    expect(statsQuery(parseView({}))).toBeNull()
    expect(listQuery(parseView({}), 1, 10)).toBeNull()
  })

  it('send the filters both share, asking for both forms of Ocellus', () => {
    const view = parseView({
      commodity: 'gold',
      side: 'supply',
      groupBy: 'origin',
      stationType: ['ocellus', 'orbis'],
      government: '$government_anarchy;',
    })
    expect(statsQuery(view)).toEqual({
      commodity: 'gold',
      side: 'supply',
      groupBy: 'origin',
      maxAge: 7,
      stationType: ['ocellus', 'bernal', 'orbis'],
      government: ['$government_anarchy;'],
    })
    expect(listQuery(view, 2, 25)).toEqual({
      commodity: 'gold',
      side: 'supply',
      maxAge: 7,
      stationType: ['ocellus', 'bernal', 'orbis'],
      government: ['$government_anarchy;'],
      page: 2,
      limit: 25,
      sort: 'price',
    })
  })

  it('search near a system only when one is given', () => {
    const near = parseView({ commodity: 'gold', nearSystem: 'Sol', maxDistance: '30', sort: 'distance' })
    expect(listQuery(near, 1, 10)).toMatchObject({ nearSystem: 'Sol', maxDistance: 30, sort: 'distance' })
    const far = parseView({ commodity: 'gold', sort: 'distance' })
    expect(listQuery(far, 1, 10)).not.toHaveProperty('nearSystem')
    expect(listQuery(far, 1, 10)?.sort).toBe('price')
  })
})

describe('groupLabel', () => {
  const name = (kind: string, value: string) => `${kind}:${value}`
  it('names each kind of group', () => {
    expect(groupLabel('none', 'all', name)).toBe('All markets')
    expect(groupLabel('security', 'medium', name)).toBe('Medium')
    expect(groupLabel('origin', 'colonised', name)).toBe('Colonised')
    expect(groupLabel('government', '$government_anarchy;', name)).toBe('government:$government_anarchy;')
    expect(groupLabel('stationType', 'orbis', name)).toBe('station:orbis')
    expect(groupLabel('state', 'boom', name)).toBe('state:boom')
  })
})

describe('formatting', () => {
  it('shows credits and light years', () => {
    expect(formatCredits(3100.4)).toBe('3,100 Cr')
    expect(formatLightYears(12.345)).toBe('12.35 ly')
  })
})

describe('priceRangeOption', () => {
  it('draws a box for each group that trades the commodity, first at the top', () => {
    const quartiles = { min: 1, p25: 2, median: 3, p75: 4, max: 5 }
    const option = priceRangeOption(
      [
        { value: 'high', label: 'High', markets: 3, trading: 2, price: quartiles, quantity: quartiles },
        { value: 'low', label: 'Low', markets: 1, trading: 0 },
      ],
      chartTheme(false, 'transparent'),
      false,
    ) as {
      yAxis: { data: string[]; inverse: boolean }
      series: { data: number[][] }[]
      tooltip: { formatter: (p: { dataIndex: number }) => string }
    }
    expect(option.yAxis).toMatchObject({ data: ['High'], inverse: true })
    expect(option.series[0]?.data).toEqual([[1, 2, 3, 4, 5]])
    expect(option.tooltip.formatter({ dataIndex: 0 })).toContain('Median: 3 Cr')
    expect(option.tooltip.formatter({ dataIndex: 0 })).toContain('2 of 3 markets trade it')
  })
})

describe('black markets', () => {
  it('ask for every black market, newest first, until a commodity is chosen', () => {
    const view = parseView({ side: 'blackmarket', security: 'low' })
    expect(statsQuery(view)).toBeNull()
    expect(listQuery(view, 1, 10)).toBeNull()
    expect(blackMarketQuery(view, 1, 10)).toEqual({ maxAge: 7, security: ['low'], page: 1, limit: 10, sort: 'updated' })
    expect(blackMarketQuery(parseView({ commodity: 'gold' }), 1, 10)).toBeNull()
  })

  it('look for illegal cargo only where it is illegal, and stolen cargo anywhere', () => {
    const illegal = parseView({ side: 'blackmarket', commodity: 'slaves', nearSystem: 'Sol' })
    expect(blackMarketQuery(illegal, 1, 10)).toMatchObject({
      illegal: 'slaves',
      nearSystem: 'Sol',
      maxDistance: 50,
      sort: 'distance',
    })
    const stolen = parseView({ side: 'blackmarket', commodity: 'gold', cargo: 'stolen' })
    expect(blackMarketQuery(stolen, 1, 10)).not.toHaveProperty('illegal')
  })

  it('keep only the orders that apply, in each mode', () => {
    const market = parseView({ commodity: 'gold', sort: 'arrival' })
    expect(listQuery(market, 1, 10)?.sort).toBe('price')
    expect(viewQuery(market)).toEqual({ commodity: 'gold' })
    const black = parseView({ side: 'blackmarket', sort: 'price', cargo: 'stolen' })
    expect(blackMarketQuery(black, 1, 10)?.sort).toBe('updated')
    expect(viewQuery(black)).toEqual({ side: 'blackmarket', cargo: 'stolen' })
    const arrival = parseView({ side: 'blackmarket', sort: 'arrival' })
    expect(viewQuery(arrival)).toEqual({ side: 'blackmarket', sort: 'arrival' })
    expect(parseView(viewQuery(arrival) as Record<string, string>)).toEqual(arrival)
  })

  it('list the illegal goods by name, or say the report did not', () => {
    expect(
      illegalList({
        prohibited: [
          { symbol: 'slaves', name: 'Slaves', rare: false },
          { symbol: 'battleweapons', name: 'Battle Weapons', rare: false },
          { symbol: 'newthing', rare: false },
        ],
      }),
    ).toBe('Battle Weapons, newthing, Slaves')
    expect(illegalList({ prohibited: [] })).toBe('None')
    expect(illegalList({})).toBe('Not reported')
  })
})
