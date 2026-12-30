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
import type { StationMarket } from '@/api/markets'
import type { Module } from '@/api/outfitting'
import { illegalNames, marketRows, modulesByCategory } from './stationStock'

const MARKET: StationMarket = {
  station: { _id: '6b274c779118d6590e5d39f6', name: 'Abell Hub' },
  market_id: '3229716992',
  updated_at: '2026-12-30T05:56:06.000Z',
  commodities: [
    {
      commodity: { symbol: 'explosives', name: 'Explosives', category: 'Chemicals', rare: false },
      buy_price: 204,
      sell_price: 184,
      stock: 596919,
      demand: 1,
      mean_price: 483,
    },
    {
      commodity: { symbol: 'agronomictreatment', name: 'Agronomic Treatment', category: 'Chemicals', rare: false },
      buy_price: 0,
      sell_price: 3465,
      stock: 0,
      demand: 8098,
    },
    { commodity: { symbol: 'capgood01', rare: false }, buy_price: 0, sell_price: 0, stock: 0, demand: 0 },
  ],
  prohibited: [
    { symbol: 'slaves', name: 'Slaves', rare: false },
    { symbol: 'basicnarcotics', name: 'Narcotics', rare: false },
  ],
}

describe('marketRows', () => {
  it('shows a price only on the side the station trades, a demand of 1 not counting', () => {
    expect(marketRows(MARKET)).toEqual([
      {
        symbol: 'explosives',
        name: 'Explosives',
        category: 'Chemicals',
        buyPrice: 204,
        stock: 596919,
        sellPrice: null,
        demand: 1,
        galacticAverage: 483,
      },
      {
        symbol: 'agronomictreatment',
        name: 'Agronomic Treatment',
        category: 'Chemicals',
        buyPrice: null,
        stock: 0,
        sellPrice: 3465,
        demand: 8098,
        galacticAverage: null,
      },
      {
        symbol: 'capgood01',
        name: 'capgood01',
        category: 'Other',
        buyPrice: null,
        stock: 0,
        sellPrice: null,
        demand: 0,
        galacticAverage: null,
      },
    ])
  })
})

describe('illegalNames', () => {
  it('names the illegal goods in alphabetical order', () => {
    expect(illegalNames(MARKET)).toEqual(['Narcotics', 'Slaves'])
  })
})

describe('modulesByCategory', () => {
  const module = (symbol: string, category?: Module['category']): Module => ({
    symbol,
    name: symbol,
    ...(category ? { category } : {}),
  })

  it('groups as outfitting does, keeping the order within each and leaving out empty groups', () => {
    const groups = modulesByCategory([
      module('int_hyperdrive_size5_class5', 'standard'),
      module('hpt_pulselaser_fixed_small', 'hardpoint'),
      module('int_fuelscoop_size5_class5', 'internal'),
      module('hpt_beamlaser_fixed_small', 'hardpoint'),
    ])
    expect(groups.map((g) => [g.label, g.modules.map((m) => m.symbol)])).toEqual([
      ['Hardpoints', ['hpt_pulselaser_fixed_small', 'hpt_beamlaser_fixed_small']],
      ['Core internals', ['int_hyperdrive_size5_class5']],
      ['Optional internals', ['int_fuelscoop_size5_class5']],
    ])
  })

  it('places modules newer than FDevIDs by their symbol, and the rest under Other', () => {
    const groups = modulesByCategory([
      module('hpt_atdumbfiremissile_turret_large_refined'),
      module('int_newthing_size1_class1'),
      module('cobramkv_armour_grade1'),
      module('something_else'),
    ])
    expect(groups.map((g) => [g.category, g.modules.map((m) => m.symbol)])).toEqual([
      ['hardpoint', ['hpt_atdumbfiremissile_turret_large_refined']],
      ['standard', ['cobramkv_armour_grade1']],
      ['internal', ['int_newthing_size1_class1']],
      ['other', ['something_else']],
    ])
  })
})
