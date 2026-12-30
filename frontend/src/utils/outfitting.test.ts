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
  availabilityOption,
  formatShare,
  MAX_ITEMS,
  parseStockView,
  stockListQuery,
  stockSort,
  stockStatsQuery,
  stockViewQuery,
  type StockView,
} from './outfitting'
import { DEFAULT_MAX_AGE, DEFAULT_MAX_DISTANCE } from './stationFilters'

const DEFAULT: StockView = parseStockView({})

describe('parseStockView', () => {
  it('starts with modules, nothing chosen, grouped by security, nearest first', () => {
    expect(DEFAULT).toMatchObject({
      kind: 'modules',
      items: [],
      groupBy: 'security',
      maxAge: DEFAULT_MAX_AGE,
      nearSystem: null,
      maxDistance: DEFAULT_MAX_DISTANCE,
      sort: 'distance',
    })
  })

  it('reads the symbols from the parameter of the kind asked for', () => {
    expect(parseStockView({ module: ['int_hyperdrive_size5_class5'], ship: 'python' }).items).toEqual([
      'int_hyperdrive_size5_class5',
    ])
    expect(parseStockView({ kind: 'ships', module: 'x', ship: ['python', 'anaconda'] })).toMatchObject({
      kind: 'ships',
      items: ['python', 'anaconda'],
    })
  })

  it('drops malformed symbols and keeps at most the API limit', () => {
    expect(parseStockView({ ship: ['Python', 'bad symbol', '<script>', 'type9'] }).items).toEqual([])
    expect(parseStockView({ kind: 'ships', ship: ['Python', 'bad symbol', 'type9'] }).items).toEqual(['type9'])
    const many = Array.from({ length: 15 }, (_, i) => `ship${String(i)}`)
    expect(parseStockView({ kind: 'ships', ship: many }).items).toHaveLength(MAX_ITEMS)
  })

  it('falls back to the defaults for unknown values', () => {
    expect(
      parseStockView({
        kind: 'cargo',
        groupBy: 'colour',
        sort: 'price',
        maxDistance: '9000',
        nearSystem: 'x'.repeat(101),
      }),
    ).toMatchObject({
      kind: 'modules',
      groupBy: 'security',
      sort: 'distance',
      maxDistance: DEFAULT_MAX_DISTANCE,
      nearSystem: null,
    })
  })

  it('reads the shared station filters and the near system', () => {
    expect(
      parseStockView({ security: ['low', 'high'], origin: 'colonised', nearSystem: ' Sol ', maxDistance: '50' }),
    ).toMatchObject({ security: ['low', 'high'], origin: 'colonised', nearSystem: 'Sol', maxDistance: 50 })
  })
})

describe('stockViewQuery', () => {
  it('leaves the defaults out', () => {
    expect(stockViewQuery(DEFAULT)).toEqual({})
  })

  it('round-trips a full view', () => {
    const view: StockView = {
      ...DEFAULT,
      kind: 'ships',
      items: ['python', 'anaconda'],
      groupBy: 'government',
      security: ['low'],
      nearSystem: 'Sol',
      maxDistance: 80,
      sort: 'arrival',
    }
    const query = stockViewQuery(view)
    expect(query).toEqual({
      kind: 'ships',
      ship: ['python', 'anaconda'],
      groupBy: 'government',
      security: ['low'],
      nearSystem: 'Sol',
      maxDistance: '80',
      sort: 'arrival',
    })
    expect(parseStockView(query as Parameters<typeof parseStockView>[0])).toEqual(view)
  })

  it('leaves out the distance without a near system, and the sort when it falls back to newest', () => {
    expect(stockViewQuery({ ...DEFAULT, maxDistance: 80, sort: 'updated' })).toEqual({})
    expect(stockViewQuery({ ...DEFAULT, nearSystem: 'Sol', sort: 'updated' })).toEqual({
      nearSystem: 'Sol',
      sort: 'updated',
    })
  })
})

describe('stockSort', () => {
  it('lists the newest reports first when nearest is asked without a system', () => {
    expect(stockSort(DEFAULT)).toBe('updated')
    expect(stockSort({ ...DEFAULT, nearSystem: 'Sol' })).toBe('distance')
    expect(stockSort({ ...DEFAULT, sort: 'arrival' })).toBe('arrival')
  })
})

describe('stockStatsQuery and stockListQuery', () => {
  it('ask nothing until something is chosen', () => {
    expect(stockStatsQuery(DEFAULT)).toBeNull()
    expect(stockListQuery(DEFAULT, 1, 10)).toBeNull()
  })

  it('pass the items, group and filters to the statistics', () => {
    expect(stockStatsQuery({ ...DEFAULT, items: ['python'], groupBy: 'origin', security: ['high'] })).toEqual({
      items: ['python'],
      groupBy: 'origin',
      maxAge: DEFAULT_MAX_AGE,
      security: ['high'],
    })
  })

  it('page the list and add the near system only when there is one', () => {
    expect(stockListQuery({ ...DEFAULT, items: ['python'] }, 2, 25)).toEqual({
      items: ['python'],
      maxAge: DEFAULT_MAX_AGE,
      page: 2,
      limit: 25,
      sort: 'updated',
    })
    expect(stockListQuery({ ...DEFAULT, items: ['python'], nearSystem: 'Sol', maxDistance: 40 }, 1, 10)).toMatchObject({
      nearSystem: 'Sol',
      maxDistance: 40,
      sort: 'distance',
    })
  })
})

describe('formatShare', () => {
  it('rounds to a whole percent, and is blank for no stations', () => {
    expect(formatShare(1, 3)).toBe('33%')
    expect(formatShare(0, 5)).toBe('0%')
    expect(formatShare(0, 0)).toBe('')
  })
})

describe('availabilityOption', () => {
  const groups = [
    { value: 'low', label: 'Low', stations: 8, selling: 2 },
    { value: 'medium', label: 'Medium', stations: 0, selling: 0 },
    { value: 'high', label: 'High', stations: 3, selling: 1 },
  ]
  type Option = {
    yAxis: { data: string[]; inverse: boolean }
    series: { data: number[] }[]
    tooltip: { formatter: (p: { dataIndex: number }) => string }
  }

  it('draws a percentage bar per group with stations, in the given order from the top', () => {
    const option = availabilityOption(groups, chartTheme(false, 'transparent'), false) as Option
    expect(option.yAxis).toMatchObject({ data: ['Low', 'High'], inverse: true })
    expect(option.series[0]?.data).toEqual([25, 33.3])
    expect(option.tooltip.formatter({ dataIndex: 1 })).toBe('High<br>1 of 3 stations sell it (33%)')
  })
})
