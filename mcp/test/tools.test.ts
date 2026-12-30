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

// Each tool against a fake API: what it asks the API for, and what it answers.

import { describe, expect, it } from 'vitest'

import { call, connect, fakeApi, page, presenceIn } from './helpers.ts'

const GAIA = {
  _id: '6b2702f0864ee4e985ee3ab2',
  name: 'Mother Gaia',
  name_lower: 'mother gaia',
  government: 'democracy',
  allegiance: 'federation',
  updated_at: '2026-12-28T00:00:00.000Z',
  faction_presence: [
    presenceIn('Sol', 0.2695, ['expansion']),
    presenceIn('Alpha Centauri', 0.04, ['war']),
    presenceIn("Barnard's Star", 0.61, ['boom', 'expansion']),
  ],
}

describe('search_factions', () => {
  it("turns display names into the API's values and pages the answer", async () => {
    const api = fakeApi({ '/ebgs/v6/factions': () => page([GAIA]) })
    const client = await connect(api)
    const { isError, summary, data } = await call(client, 'search_factions', {
      name: 'gaia',
      government: ['Democracy'],
      allegiance: ['federation'],
      activeState: ['Boom'],
      influenceAbove: 60,
    })
    expect(isError).toBe(false)
    expect(summary).toBe('1 factions match; page 1 of 1.')
    const query = api.requests.find((r) => r.path === '/ebgs/v6/factions')?.query
    expect(Object.fromEntries(query ?? [])).toEqual({
      contains: 'gaia',
      government: 'democracy',
      allegiance: 'federation',
      activeState: 'boom',
      influenceGT: '0.6',
      minimal: 'true',
      page: '1',
    })
    expect(data).toMatchObject({
      total: 1,
      factions: [{ name: 'Mother Gaia', allegiance: 'Federation', government: 'Democracy' }],
    })
  })

  it("names the choices for a display name it doesn't know, without asking the API", async () => {
    const api = fakeApi({})
    const client = await connect(api)
    const { isError, summary } = await call(client, 'search_factions', { activeState: ['Bom'] })
    expect(isError).toBe(true)
    expect(summary).toBe('Unknown state "Bom". Choose from: Boom, Expansion, None, War.')
    expect(api.requests.some((r) => r.path === '/ebgs/v6/factions')).toBe(false)
  })
})

describe('get_faction', () => {
  it('lists systems by influence, filtered and trimmed, with state counts', async () => {
    const client = await connect(fakeApi({ '/ebgs/v6/factions': () => page([GAIA]) }))
    const { data, summary } = await call(client, 'get_faction', { name: 'Mother Gaia', state: 'expansion', limit: 1 })
    expect(summary).toBe('Mother Gaia is in 3 systems; 2 match, showing 1.')
    expect(data).toMatchObject({
      systems: 3,
      matching_systems: 2,
      omitted_systems: 1,
      active_states_by_system_count: { Expansion: 2, War: 1, Boom: 1 },
      presence: [
        {
          system: "Barnard's Star",
          influence_percent: 61,
          active_states: ['Boom', 'Expansion'],
          happiness: 'Happy',
        },
      ],
    })
  })

  it('says how to find the name when no faction has it', async () => {
    const client = await connect(fakeApi({ '/ebgs/v6/factions': () => page([]) }))
    const { isError, summary } = await call(client, 'get_faction', { name: 'Nobody' })
    expect(isError).toBe(true)
    expect(summary).toBe('No faction is named "Nobody". Use search_factions to find the exact name.')
  })
})

describe('get_faction_history', () => {
  it("asks for a carried-forward window and sorts each system's points", async () => {
    const entry = (time: string, influence: number) => ({
      ...presenceIn('Sol', influence),
      _id: '6b2702f0864ee4e985ee3ab3',
      updated_by: 'EDDN',
      system: 'Sol',
      system_lower: 'sol',
      updated_at: time,
    })
    const api = fakeApi({
      '/ebgs/v6/factions': () =>
        page([
          {
            ...GAIA,
            history: [entry('2026-12-27T00:00:00.000Z', 0.27), entry('2026-12-20T00:00:00.000Z', 0.25)],
          },
        ]),
    })
    const client = await connect(api)
    const { data } = await call(client, 'get_faction_history', {
      name: 'Mother Gaia',
      system: 'Sol',
      days: 2,
      until: '2026-12-28T00:00:00Z',
    })
    const query = Object.fromEntries(api.requests.find((r) => r.path === '/ebgs/v6/factions')?.query ?? [])
    expect(query).toMatchObject({
      name: 'Mother Gaia',
      system: 'Sol',
      filterSystemInHistory: 'true',
      carryForward: 'true',
      timeMin: String(Date.parse('2026-12-26T00:00:00Z')),
      timeMax: String(Date.parse('2026-12-28T00:00:00Z')),
    })
    expect(data).toMatchObject({
      systems: 1,
      series: [
        {
          system: 'Sol',
          current_influence_percent: 26.95,
          points: [
            { time: '2026-12-20T00:00:00.000Z', influence_percent: 25 },
            { time: '2026-12-27T00:00:00.000Z', influence_percent: 27 },
          ],
        },
      ],
    })
  })
})

describe('the other tools', () => {
  it('get_system shows factions by influence and PowerPlay values', async () => {
    const sol = {
      _id: '6b270359864ee4e985ee3ce8',
      name: 'Sol',
      name_lower: 'sol',
      x: 0,
      y: 0,
      z: 0,
      population: 100,
      government: '$government_democracy;',
      allegiance: 'federation',
      security: '$system_security_high;',
      primary_economy: '$economy_refinery;',
      secondary_economy: '$economy_service;',
      controlling_minor_faction_cased: 'Mother Gaia',
      updated_at: '2026-12-28T00:00:00.000Z',
      factions: [
        { name: 'Small', faction_details: { ...GAIA, name: 'Small', faction_presence: presenceIn('Sol', 0.1) } },
        { name: 'Mother Gaia', assets: 22, faction_details: { ...GAIA, faction_presence: presenceIn('Sol', 0.9) } },
      ],
      conflicts: [],
      powerplay: {
        powers: ['Jerome Archer'],
        conflict_progress: [],
        controlling_power: 'Jerome Archer',
        control_progress: 0.3616,
        updated_at: '2026-12-28T00:00:00.000Z',
      },
    }
    const api = fakeApi({ '/ebgs/v6/systems': () => page([sol]) })
    const client = await connect(api)
    const { data } = await call(client, 'get_system', { name: 'sol' })
    expect(api.requests.find((r) => r.path === '/ebgs/v6/systems')?.query.get('factionDetails')).toBe('true')
    expect(data).toMatchObject({
      name: 'Sol',
      government: 'Democracy',
      security: 'High',
      primary_economy: 'Refinery',
      factions: [
        { name: 'Mother Gaia', assets: 22, influence_percent: 90 },
        { name: 'Small', influence_percent: 10 },
      ],
      powerplay: { controlling_power: 'Jerome Archer', control_progress_percent: 36.16 },
    })
  })

  it('search_systems searches around a system as a sphere', async () => {
    const api = fakeApi({ '/ebgs/v6/systems': () => page([]) })
    const client = await connect(api)
    await call(client, 'search_systems', { near: 'Sol', distance: 12, controlledBy: 'Mother Gaia' })
    const query = Object.fromEntries(api.requests.find((r) => r.path === '/ebgs/v6/systems')?.query ?? [])
    expect(query).toMatchObject({
      referenceSystem: 'Sol',
      referenceDistance: '12',
      sphere: 'true',
      faction: 'Mother Gaia',
      factionControl: 'true',
    })
  })

  it('search_stations needs a name, system or faction', async () => {
    const client = await connect(fakeApi({}))
    const { isError } = await call(client, 'search_stations', { type: ['Orbis Starport'] })
    expect(isError).toBe(true)
  })

  it('get_ticks gives the latest tick, or those in a window', async () => {
    const api = fakeApi({
      '/ebgs/v6/ticks': () => [
        { _id: '6b317300000000000012fcec', time: '2026-12-27T16:23:07.000Z', updated_at: '2026-12-27T20:20:16.388Z' },
      ],
    })
    const client = await connect(api)
    expect((await call(client, 'get_ticks', {})).data).toEqual({ ticks: ['2026-12-27T16:23:07.000Z'] })
    expect([...(api.requests.at(-1)?.query.keys() ?? [])]).toEqual([])
    await call(client, 'get_ticks', { days: 3 })
    expect([...(api.requests.at(-1)?.query.keys() ?? [])]).toEqual(['timeMin', 'timeMax'])
  })

  it('get_service_health says which services are down, and when data last arrived', async () => {
    const health = {
      checkedAt: '2026-12-28T10:00:00.000Z',
      status: 'degraded',
      services: [
        { name: 'Backend', status: 'up' },
        { name: 'EDDN listener', status: 'unhealthy' },
        { name: 'Guild bot', status: 'not-configured' },
      ],
      lastEddnMessageAt: '2026-12-28T09:00:00.000Z',
      lastTickAt: '2026-12-27T16:23:07.000Z',
    }
    const client = await connect(fakeApi({ '/ebgs/v6/health': () => health }))
    const answer = await call(client, 'get_service_health', {})
    expect(answer.summary).toBe('Not all services are up: EDDN listener is unhealthy.')
    expect(answer.data).toEqual(health)
    const upClient = await connect(fakeApi({ '/ebgs/v6/health': () => ({ ...health, status: 'up' }) }))
    expect((await call(upClient, 'get_service_health', {})).summary).toBe(
      'All services are up. Last EDDN message: 2026-12-28T09:00:00.000Z; last tick: 2026-12-27T16:23:07.000Z.',
    )
  })

  it("get_powerplay_booms only accepts the spec's powers", async () => {
    const client = await connect(fakeApi({}))
    const { isError } = await call(client, 'get_powerplay_booms', { power: 'Nobody', kind: 'acquisitions' })
    expect(isError).toBe(true)
  })

  it("passes on the API's own message for a refused request, and hides a fault's", async () => {
    const api = fakeApi({
      '/ebgs/v6/factions': () => Response.json({ message: 'Too much history: narrow the window' }, { status: 400 }),
      '/ebgs/v6/systems': () => Response.json({ message: 'secret internals' }, { status: 500 }),
    })
    const client = await connect(api)
    expect((await call(client, 'get_faction', { name: 'Mother Gaia' })).summary).toBe(
      'The Elite BGS API refused the request: Too much history: narrow the window',
    )
    expect((await call(client, 'get_system', { name: 'Sol' })).summary).toBe(
      'The Elite BGS API could not answer just now. Try again shortly.',
    )
  })
})

describe('market tools', () => {
  const COMMODITY = { symbol: 'agronomictreatment', name: 'Agronomic Treatment', category: 'Chemicals', rare: false }

  it("get_market_stats sends the filters as the API's values and labels the groups", async () => {
    const api = fakeApi({
      '/ebgs/v6/markets/stats': () => ({
        commodity: COMMODITY,
        side: 'demand',
        groupBy: 'government',
        maxAge: 7,
        markets: 3,
        groups: [
          {
            value: '$government_anarchy;',
            markets: 1,
            trading: 1,
            price: { min: 3000, p25: 3000, median: 3000, p75: 3000, max: 3000 },
            quantity: { min: 50, p25: 50, median: 50, p75: 50, max: 50 },
          },
          { value: '$government_democracy;', markets: 2, trading: 0 },
        ],
      }),
    })
    const client = await connect(api)
    const answer = await call(client, 'get_market_stats', {
      commodity: 'Agronomic Treatment',
      group_by: 'government',
      economy: ['Refinery'],
      min_strength: 2,
      state: ['Boom', 'None'],
      security: ['High', 'Low'],
      station_type: ['Orbis Starport'],
      origin: 'colonised',
    })
    const query = api.requests.at(-1)?.query
    expect(query?.get('commodity')).toBe('Agronomic Treatment')
    expect(query?.get('groupBy')).toBe('government')
    expect(query?.getAll('economy')).toEqual(['$economy_refinery;'])
    expect(query?.get('minStrength')).toBe('2')
    expect(query?.getAll('state')).toEqual(['boom', 'none'])
    expect(query?.getAll('security')).toEqual(['high', 'low'])
    expect(query?.getAll('stationType')).toEqual(['orbis'])
    expect(query?.get('origin')).toBe('colonised')
    expect(query?.get('maxAge')).toBe('7')
    expect(answer.summary).toBe('Agronomic Treatment (demand): 3 markets reported in the last 7 days, in 2 groups.')
    expect(answer.data).toMatchObject({
      groups: [
        {
          group: 'Criminal',
          markets: 1,
          trading: 1,
          price: { min: 3000, p25: 3000, median: 3000, p75: 3000, max: 3000 },
          quantity: { min: 50, p25: 50, median: 50, p75: 50, max: 50 },
        },
        { group: 'Democracy', markets: 2, trading: 0 },
      ],
    })
  })

  it('get_market_stats names the choices for an unknown government without asking the API', async () => {
    const api = fakeApi({})
    const client = await connect(api)
    const answer = await call(client, 'get_market_stats', { commodity: 'Gold', government: ['Anarchy'] })
    expect(answer.isError).toBe(true)
    expect(answer.summary).toBe('Unknown government "Anarchy". Choose from: Criminal, Democracy.')
    expect(api.requests.some((r) => r.path.startsWith('/ebgs/v6/markets'))).toBe(false)
  })

  it('find_markets searches near a system and formats each station', async () => {
    const api = fakeApi({
      '/ebgs/v6/markets': () => ({
        commodity: COMMODITY,
        side: 'supply',
        ...page([
          {
            market_id: '3228342528',
            station: {
              _id: '6b2702f0864ee4e985ee3ab3',
              name: 'Jaques Station',
              type: 'orbis',
              economy: '$economy_refinery;',
            },
            system: { _id: '6b2702f0864ee4e985ee3ab1', name: 'Colonia' },
            distance: 12.5,
            price: 3100,
            quantity: 400,
            bracket: 2,
            status_flags: ['producer'],
            updated_at: '2026-12-29T10:00:00.000Z',
            owner: { _id: '6b2702f0864ee4e985ee3ab2', name: 'Jaques' },
            owner_active_states: [{ state: 'boom' }],
            security_level: 'high',
            government: '$government_democracy;',
            population: 1000000,
            origin: 'original',
          },
        ]),
      }),
    })
    const client = await connect(api)
    const answer = await call(client, 'find_markets', {
      commodity: 'agronomictreatment',
      side: 'supply',
      near_system: 'Colonia',
      max_distance_ly: 20,
      sort: 'distance',
    })
    const query = api.requests.at(-1)?.query
    expect(query?.get('nearSystem')).toBe('Colonia')
    expect(query?.get('maxDistance')).toBe('20')
    expect(query?.get('sort')).toBe('distance')
    expect(query?.get('side')).toBe('supply')
    expect(answer.summary).toBe('1 station sells Agronomic Treatment; page 1 of 1.')
    expect(answer.data).toMatchObject({
      markets: [
        {
          station: 'Jaques Station',
          station_type: 'Orbis Starport',
          economy: 'Refinery',
          system: 'Colonia',
          distance_ly: 12.5,
          price: 3100,
          quantity: 400,
          producer: true,
          owner: 'Jaques',
          owner_states: ['Boom'],
          security: 'high',
          government: 'Democracy',
          population: 1000000,
          origin: 'original',
          reported_at: '2026-12-29T10:00:00.000Z',
        },
      ],
    })
  })

  it('find_markets leaves out the distance without a system', async () => {
    const api = fakeApi({ '/ebgs/v6/markets': () => ({ commodity: COMMODITY, side: 'demand', ...page([]) }) })
    const client = await connect(api)
    await call(client, 'find_markets', { commodity: 'Agronomic Treatment' })
    const query = api.requests.at(-1)?.query
    expect(query?.has('maxDistance')).toBe(false)
    expect(query?.has('nearSystem')).toBe(false)
  })

  it('find_black_markets finds where a commodity is illegal, near a system', async () => {
    const api = fakeApi({
      '/ebgs/v6/markets/black-markets': () => ({
        commodity: { symbol: 'battleweapons', name: 'Battle Weapons', category: 'Weapons', rare: false },
        average_price: 7137,
        ...page([
          {
            market_id: '3228342528',
            station: {
              _id: '6b2702f0864ee4e985ee3ab3',
              name: 'Horch Port',
              type: 'orbis',
              distance_from_star: 412.4,
            },
            system: { _id: '6b2702f0864ee4e985ee3ab1', name: 'Arque' },
            distance: 60.42,
            updated_at: '2026-12-29T10:00:00.000Z',
            owner_active_states: [],
            security_level: 'low',
            government: '$government_anarchy;',
            origin: 'original',
            prohibited: [
              { symbol: 'battleweapons', name: 'Battle Weapons', rare: false },
              { symbol: 'newthing', rare: false },
            ],
          },
          {
            market_id: '3228342529',
            station: { _id: '6b2702f0864ee4e985ee3ab4', name: 'Quiet Hub' },
            updated_at: '2026-12-29T09:00:00.000Z',
            owner_active_states: [],
            security_level: 'medium',
            origin: 'original',
          },
        ]),
      }),
    })
    const client = await connect(api)
    const answer = await call(client, 'find_black_markets', {
      commodity: 'Battle Weapons',
      near_system: 'Arque',
      security: ['Low'],
    })
    const query = api.requests.at(-1)?.query
    expect(query?.get('illegal')).toBe('Battle Weapons')
    expect(query?.get('nearSystem')).toBe('Arque')
    expect(query?.getAll('security')).toEqual(['low'])
    expect(answer.summary).toBe('2 black markets where Battle Weapons is illegal; page 1 of 1.')
    expect(answer.data).toMatchObject({
      commodity: 'Battle Weapons',
      galactic_average_price: 7137,
      stations: [
        {
          station: 'Horch Port',
          station_type: 'Orbis Starport',
          distance_from_star_ls: 412,
          system: 'Arque',
          distance_ly: 60.42,
          illegal_here: ['Battle Weapons', 'newthing'],
          security: 'low',
          government: 'Criminal',
        },
        { station: 'Quiet Hub', illegal_here: 'not reported' },
      ],
    })
  })

  it('list_commodities lists them, by category when asked', async () => {
    const api = fakeApi({
      '/ebgs/v6/markets/commodities': () => [
        COMMODITY,
        { symbol: 'gold', name: 'Gold', category: 'Metals', rare: false },
        { symbol: 'lavianbrandy', name: 'Lavian Brandy', category: 'Legal Drugs', rare: true },
        { symbol: 'newthing', rare: false },
      ],
    })
    const client = await connect(api)
    expect((await call(client, 'list_commodities', {})).data).toEqual({
      commodities: [
        { name: 'Agronomic Treatment', category: 'Chemicals' },
        { name: 'Gold', category: 'Metals' },
        { name: 'Lavian Brandy', category: 'Legal Drugs', rare: true },
        { name: 'newthing' },
      ],
    })
    const metals = await call(client, 'list_commodities', { category: 'metals' })
    expect(metals.summary).toBe('1 commodity in metals.')
  })
})
