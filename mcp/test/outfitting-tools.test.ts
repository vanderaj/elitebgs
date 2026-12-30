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

// The outfitting and shipyard tools against a fake API: names turned into symbols, the
// filters sent, and the answers.

import { describe, expect, it } from 'vitest'

import { call, connect, fakeApi, page } from './helpers.ts'

const FSD = {
  symbol: 'int_hyperdrive_size5_class5',
  name: '5A Frame Shift Drive',
  group: 'Frame Shift Drive',
  category: 'standard',
  size: 5,
  rating: 'A',
}
const FSD_B = {
  symbol: 'int_hyperdrive_size5_class4',
  name: '5B Frame Shift Drive',
  group: 'Frame Shift Drive',
  category: 'standard',
  size: 5,
  rating: 'B',
}
const LASER = {
  symbol: 'hpt_pulselaser_gimbal_medium',
  name: '2F Pulse Laser (Gimballed)',
  group: 'Pulse Laser',
  category: 'hardpoint',
  mount: 'Gimballed',
  size: 2,
  rating: 'F',
}
const MODULES = [FSD, FSD_B, LASER]
const SHIPS = [
  { symbol: 'python', name: 'Python' },
  { symbol: 'type9', name: 'Type-9 Heavy' },
]
const LISTING = {
  market_id: '3228342528',
  station: { _id: '6b2702f0864ee4e985ee3ab3', name: 'Jaques Station', type: 'orbis', economy: '$economy_refinery;', distance_from_star: 1234.6 },
  system: { _id: '6b2702f0864ee4e985ee3ab1', name: 'Colonia' },
  distance: 12.5,
  updated_at: '2026-12-29T10:00:00.000Z',
  owner: { _id: '6b2702f0864ee4e985ee3ab2', name: 'Jaques' },
  owner_active_states: [{ state: 'boom' }],
  security_level: 'low',
  government: '$government_anarchy;',
  population: 1000000,
  origin: 'original',
} // prettier-ignore

const routes = {
  '/ebgs/v6/outfitting/modules': () => MODULES,
  '/ebgs/v6/shipyards/ships': () => SHIPS,
}

describe('outfitting and shipyard tools', () => {
  it('find_outfitting turns names into symbols and formats each station', async () => {
    const api = fakeApi({
      ...routes,
      '/ebgs/v6/outfitting': () => ({ modules: [FSD, LASER], ...page([LISTING]) }),
    })
    const client = await connect(api)
    const answer = await call(client, 'find_outfitting', {
      modules: ['5a frame shift drive', 'hpt_pulselaser_gimbal_medium'],
      near_system: 'Colonia',
      security: ['Low'],
      government: ['Criminal'],
    })
    const query = api.requests.at(-1)?.query
    expect(query?.getAll('module')).toEqual([FSD.symbol, LASER.symbol])
    expect(query?.get('nearSystem')).toBe('Colonia')
    expect(query?.get('maxDistance')).toBe('50')
    expect(query?.getAll('security')).toEqual(['low'])
    expect(query?.getAll('government')).toEqual(['$government_anarchy;'])
    expect(query?.has('sort')).toBe(false)
    expect(answer.summary).toBe('1 station sells 5A Frame Shift Drive, 2F Pulse Laser (Gimballed); page 1 of 1.')
    expect(answer.data).toMatchObject({
      stations: [
        {
          station: 'Jaques Station',
          station_type: 'Orbis Starport',
          economy: 'Refinery',
          distance_from_star_ls: 1235,
          system: 'Colonia',
          distance_ly: 12.5,
          owner_states: ['Boom'],
          security: 'low',
          government: 'Criminal',
          origin: 'original',
        },
      ],
    })
  })

  it('suggests names for an unknown module without searching', async () => {
    const api = fakeApi(routes)
    const client = await connect(api)
    const answer = await call(client, 'find_outfitting', { modules: ['Frame Shift Drive'] })
    expect(answer.isError).toBe(true)
    expect(answer.summary).toBe(
      'No module is called "Frame Shift Drive". Did you mean: 5A Frame Shift Drive; 5B Frame Shift Drive?',
    )
    expect(api.requests.some((r) => r.path === '/ebgs/v6/outfitting')).toBe(false)
  })

  it('get_outfitting_stats labels the groups', async () => {
    const api = fakeApi({
      ...routes,
      '/ebgs/v6/outfitting/stats': () => ({
        modules: [FSD],
        groupBy: 'government',
        maxAge: 7,
        stations: 3,
        groups: [
          { value: '$government_anarchy;', stations: 1, selling: 0 },
          { value: '$government_democracy;', stations: 2, selling: 2 },
        ],
      }),
    })
    const client = await connect(api)
    const answer = await call(client, 'get_outfitting_stats', {
      modules: ['5A Frame Shift Drive'],
      group_by: 'government',
    })
    expect(api.requests.at(-1)?.query.get('groupBy')).toBe('government')
    expect(answer.summary).toBe(
      '5A Frame Shift Drive: 3 stations reported their outfitting in the last 7 days, in 2 groups.',
    )
    expect(answer.data).toMatchObject({
      groups: [
        { group: 'Criminal', stations: 1, selling: 0 },
        { group: 'Democracy', stations: 2, selling: 2 },
      ],
    })
  })

  it('list_modules searches by name and category', async () => {
    const client = await connect(fakeApi(routes))
    const answer = await call(client, 'list_modules', { search: 'frame shift', category: 'standard' })
    expect(answer.summary).toBe('2 modules.')
    expect(answer.data).toMatchObject({
      modules: [
        { name: '5A Frame Shift Drive', category: 'standard', class: 5, rating: 'A' },
        { name: '5B Frame Shift Drive', category: 'standard', class: 5, rating: 'B' },
      ],
    })
  })

  it('find_shipyards and get_shipyard_stats ask by symbol', async () => {
    const api = fakeApi({
      ...routes,
      '/ebgs/v6/shipyards': () => ({ ships: [SHIPS[1]], ...page([]) }),
      '/ebgs/v6/shipyards/stats': () => ({ ships: [SHIPS[0]], groupBy: 'none', maxAge: 7, stations: 2, groups: [{ value: 'all', stations: 2, selling: 1 }] }),
    }) // prettier-ignore
    const client = await connect(api)
    const found = await call(client, 'find_shipyards', { ships: ['Type-9 Heavy'], sort: 'arrival' })
    expect(api.requests.at(-1)?.query.getAll('ship')).toEqual(['type9'])
    expect(api.requests.at(-1)?.query.get('sort')).toBe('arrival')
    expect(found.summary).toBe('0 stations sell Type-9 Heavy; page 1 of 1.')
    const stats = await call(client, 'get_shipyard_stats', { ships: ['python'] })
    expect(stats.data).toMatchObject({ groups: [{ group: 'all', stations: 2, selling: 1 }] })
    expect((await call(client, 'list_ships', {})).data).toEqual({ ships: ['Python', 'Type-9 Heavy'] })
  })

  it('get_station_equipment finds the station and says what it has not reported', async () => {
    const station = { _id: '6b2702f0864ee4e985ee3ab3', name: 'Jaques Station', system: 'Colonia' }
    const api = fakeApi({
      '/ebgs/v6/stations': () => page([station]),
      '/ebgs/v6/outfitting/station': () => ({
        station: { _id: station._id, name: station.name },
        market_id: '3228342528',
        updated_at: '2026-12-29T10:00:00.000Z',
        modules: [FSD, LASER],
      }),
    })
    const client = await connect(api)
    const answer = await call(client, 'get_station_equipment', { station: 'jaques station' })
    expect(api.requests.find((r) => r.path === '/ebgs/v6/stations')?.query.getAll('name')).toEqual(['jaques station'])
    expect(answer.summary).toBe('Jaques Station (Colonia): 2 modules, no shipyard reported.')
    expect(answer.data).toEqual({
      station: 'Jaques Station',
      system: 'Colonia',
      outfitting: {
        reported_at: '2026-12-29T10:00:00.000Z',
        modules: ['5A Frame Shift Drive', '2F Pulse Laser (Gimballed)'],
      },
    })
  })

  it('get_station_market lists what the station sells and buys, and what is illegal there', async () => {
    const station = { _id: '6b2702f0864ee4e985ee3ab3', name: 'Jaques Station', system: 'Colonia' }
    const gold = { symbol: 'gold', name: 'Gold', category: 'Metals', rare: false }
    const grain = { symbol: 'grain', name: 'Grain', category: 'Foods', rare: false }
    const api = fakeApi({
      '/ebgs/v6/stations': () => page([station]),
      '/ebgs/v6/markets/station': () => ({
        station: { _id: station._id, name: station.name },
        market_id: '3228342528',
        updated_at: '2026-12-29T10:00:00.000Z',
        commodities: [
          { commodity: grain, buy_price: 0, sell_price: 520, stock: 0, demand: 4000 },
          { commodity: gold, buy_price: 46012, sell_price: 45800, stock: 1200, demand: 1 },
        ],
        prohibited: [{ symbol: 'slaves', name: 'Slaves', rare: false }],
      }),
    })
    const client = await connect(api)
    const answer = await call(client, 'get_station_market', { station: 'Jaques Station', system: 'Colonia' })
    expect(api.requests.find((r) => r.path === '/ebgs/v6/markets/station')?.query.get('id')).toBe(station._id)
    expect(answer.summary).toBe('Jaques Station (Colonia): sells 1 commodity, buys 1 commodity, 1 illegal.')
    expect(answer.data).toEqual({
      station: 'Jaques Station',
      system: 'Colonia',
      reported_at: '2026-12-29T10:00:00.000Z',
      sells: [{ commodity: 'Gold', price: 46012, stock: 1200 }],
      buys: [{ commodity: 'Grain', price: 520, demand: 4000 }],
      illegal: ['Slaves'],
    })
  })

  it('get_station_market says when no market is reported', async () => {
    const api = fakeApi({ '/ebgs/v6/stations': () => page([{ _id: 'a', name: 'Hub', system: 'Sol' }]) })
    const client = await connect(api)
    expect((await call(client, 'get_station_market', { station: 'Hub' })).summary).toBe(
      'Hub (Sol): no market reported.',
    )
  })

  it('get_station_equipment asks for the system when the name is shared', async () => {
    const api = fakeApi({
      '/ebgs/v6/stations': () =>
        page([
          { _id: 'a', name: 'Hub', system: 'Sol' },
          { _id: 'b', name: 'Hub', system: 'Lave' },
        ]),
    })
    const client = await connect(api)
    const answer = await call(client, 'get_station_equipment', { station: 'Hub' })
    expect(answer.isError).toBe(true)
    expect(answer.summary).toBe('Several stations are called "Hub": give system, one of Sol, Lave.')
  })
})
