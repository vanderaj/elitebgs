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

// Characterization and contract tests: pin what the public v6 API returns, so
// upgrades and refactors can prove they changed nothing, and check every response
// against the OpenAPI spec (openapi/dist/openapi.json). Inputs are picked from the
// committed fixtures; if a snapshot changes, the behaviour changed.

import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { checkResponse, spec } from '../src/modules/openapi/index.ts'
import { type FixtureRow, type TestContext, first, startApp, stopApp } from './helpers/app.ts'

let ctx: TestContext
// Inputs picked from the fixtures (table rows)
let pick: {
  faction: FixtureRow
  multiSystemFaction: FixtureRow
  system: FixtureRow
  systemWithConflict: FixtureRow
  station: FixtureRow
  activeState: string
  pendingState: string
  recoveringState: string
  timeMin: number
  timeMax: number
}

beforeAll(async () => {
  ctx = await startApp()
  vi.useFakeTimers({ toFake: ['Date'], now: ctx.now })
  const byName = (a: FixtureRow, b: FixtureRow): number => a.name_lower.localeCompare(b.name_lower)
  // Each faction with its presences, as the API lists them
  const presencesOf = (faction: FixtureRow): FixtureRow[] =>
    ctx.fixtures.faction_presence.filter((p) => p.faction_id === faction._id)
  const factions = [...ctx.fixtures.factions].sort(byName).map((f) => ({ ...f, faction_presence: presencesOf(f) }))
  const systems = [...ctx.fixtures.systems].sort(byName)
  const stations = [...ctx.fixtures.stations].sort(byName)
  const presence = factions.flatMap((f) => f.faction_presence.map((p) => ({ faction: f, p })))
  const withActive = presence.find(({ p }) => p.active_states?.length)
  const withPending = presence.find(({ p }) => p.pending_states?.length)
  const withRecovering = presence.find(({ p }) => p.recovering_states?.length)
  const ticks = ctx.fixtures.ticks.map((t) => t.time as string).sort()
  pick = {
    faction: first(factions),
    multiSystemFaction: first([...factions].sort((a, b) => b.faction_presence.length - a.faction_presence.length)),
    system: first(systems),
    systemWithConflict: systems.find((s) => s.conflicts?.length) ?? first(systems),
    station: stations[0] ?? { name: 'none', _id: '000000000000000000000000' },
    activeState: withActive?.p.active_states[0].state ?? 'none',
    pendingState: withPending?.p.pending_states[0].state ?? 'none',
    recoveringState: withRecovering?.p.recovering_states[0].state ?? 'none',
    timeMin: Date.parse(ticks[0] ?? ''),
    timeMax: ctx.now.getTime(),
  }
})

afterAll(async () => {
  vi.useRealTimers()
  await stopApp()
})

/** The spec's operationId for a request path under /api, or undefined. */
function operationFor(url: string): string | undefined {
  const path = url.replace(/^\/api/, '')
  for (const [template, item] of Object.entries(spec.paths)) {
    if (new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`).test(path)) return item.get?.operationId
  }
  return undefined
}

/** GET, check the response against the OpenAPI spec, and return what to snapshot. */
// The body is any: the tests read it as the JSON the spec describes
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function get(url: string, query: Record<string, unknown> = {}): Promise<{ status: number; body: any }> {
  const res = await request(ctx.app).get(url).query(query)
  const operationId = operationFor(url)
  expect(operationId, `${url} is in the OpenAPI spec`).toBeDefined()
  expect(
    checkResponse(operationId ?? '', res.status, res.body),
    `${url} ${String(res.status)} matches the spec`,
  ).toBeNull()
  return { status: res.status, body: res.body }
}

describe('GET /api/ebgs/v6/factions', () => {
  const url = '/api/ebgs/v6/factions'
  const cases = {
    'no parameters': () => ({}),
    'page 2': () => ({ allegiance: pick.faction.allegiance, page: 2 }),
    'by name': () => ({ name: pick.faction.name }),
    'by name, different case': () => ({ name: pick.faction.name.toUpperCase() }),
    'by id': () => ({ id: pick.faction._id }),
    beginsWith: () => ({ beginsWith: pick.faction.name.slice(0, 3) }),
    'by allegiance': () => ({ allegiance: pick.faction.allegiance }),
    'by government': () => ({ government: pick.faction.government }),
    'by system': () => ({ system: pick.multiSystemFaction.faction_presence[0].system_name }),
    'by systemId': () => ({ systemId: pick.multiSystemFaction.faction_presence[0].system_id }),
    'by activeState': () => ({ activeState: pick.activeState }),
    'by pendingState': () => ({ pendingState: pick.pendingState }),
    'by recoveringState': () => ({ recoveringState: pick.recoveringState }),
    'influence range': () => ({ influenceGT: 0.1, influenceLT: 0.5 }),
    minimal: () => ({ name: pick.faction.name, minimal: true }),
    count: () => ({ name: pick.multiSystemFaction.name, count: 2 }),
    'history window': () => ({ name: pick.multiSystemFaction.name, timeMin: pick.timeMin, timeMax: pick.timeMax }),
    'no match': () => ({ name: 'No Such Faction Anywhere' }),
    'invalid id': () => ({ id: 'not-an-object-id' }),
    'operator injection in name': () => ({ 'name[$ne]': 'x' }),
    systemDetails: () => ({ name: pick.multiSystemFaction.name, systemDetails: true }),
    'history for one system only': () => ({
      system: pick.multiSystemFaction.faction_presence[0].system_name,
      filterSystemInHistory: true,
      timeMin: pick.timeMin,
      timeMax: pick.timeMax,
    }),
    'state and influence in the same system': () => ({ activeState: pick.activeState, influenceGT: 0.05 }),
    'influenceLT alone': () => ({ influenceLT: 0.02 }),
    'minimal with history': () => ({ name: pick.faction.name, minimal: true, count: 1 }),
    'page is not a number': () => ({ name: pick.faction.name, page: 'two' }),
    'count over the limit': () => ({ name: pick.faction.name, count: 101 }),
    'influence out of range': () => ({ influenceGT: 40 }),
  }
  for (const [label, query] of Object.entries(cases)) {
    it(label, async () => {
      expect(await get(url, query())).toMatchSnapshot()
    })
  }
  it('selects several values with a repeated key', async () => {
    const names = [pick.faction.name, pick.multiSystemFaction.name]
    const qs = new URLSearchParams([['minimal', 'true'], ...names.map((n) => ['name', n])])
    const res = await request(ctx.app).get(`${url}?${qs.toString()}`)
    expect(res.status).toBe(200)
    expect(res.body.docs.map((d: { name: string }) => d.name).sort()).toEqual([...new Set(names)].sort())
  })
})

describe('GET /api/ebgs/v6/systems', () => {
  const url = '/api/ebgs/v6/systems'
  const cases = {
    'no parameters': () => ({}),
    'by name': () => ({ name: pick.system.name }),
    'by name, different case': () => ({ name: pick.system.name.toLowerCase() }),
    'by id': () => ({ id: pick.system._id }),
    beginsWith: () => ({ beginsWith: pick.system.name.slice(0, 2) }),
    'by allegiance': () => ({ allegiance: pick.system.allegiance }),
    'by government': () => ({ government: pick.system.government }),
    'by state': () => ({ state: pick.system.state }),
    'by primaryEconomy': () => ({ primaryEconomy: pick.system.primary_economy }),
    'by secondaryEconomy': () => ({ secondaryEconomy: pick.system.secondary_economy }),
    'by security': () => ({ security: pick.system.security }),
    'by faction': () => ({ faction: pick.system.controlling_minor_faction }),
    'by faction, controlling only': () => ({ faction: pick.system.controlling_minor_faction, factionControl: true }),
    'reference distance': () => ({ referenceDistance: 50, referenceDistanceMin: 0, name: pick.system.name }),
    'near a reference system': () => ({ referenceSystem: pick.system.name, referenceDistance: 30 }),
    'near a reference system id': () => ({ referenceSystemId: pick.system._id, referenceDistance: 30 }),
    'with conflict': () => ({ name: pick.systemWithConflict.name }),
    minimal: () => ({ name: pick.system.name, minimal: true }),
    count: () => ({ name: pick.system.name, count: 2 }),
    'history window': () => ({ name: pick.system.name, timeMin: pick.timeMin, timeMax: pick.timeMax }),
    'no match': () => ({ name: 'No Such System' }),
    'invalid id': () => ({ id: 'nope' }),
    'operator injection in name': () => ({ 'name[$gt]': '' }),
    factionDetails: () => ({ name: pick.systemWithConflict.name, factionDetails: true }),
    'factionHistory with count': () => ({ name: pick.system.name, count: 2, factionHistory: true }),
    'by activeState': () => ({ activeState: pick.activeState }),
    'by pendingState': () => ({ pendingState: pick.pendingState }),
    'by recoveringState': () => ({ recoveringState: pick.recoveringState }),
    'influence range': () => ({ influenceGT: 0.3, influenceLT: 0.5 }),
    'by factionAllegiance': () => ({ factionAllegiance: pick.faction.allegiance }),
    'by factionGovernment': () => ({ factionGovernment: pick.faction.government }),
    'by faction id, controlling only': () => ({
      factionId: pick.system.controlling_minor_faction_id,
      factionControl: true,
    }),
    sphere: () => ({ referenceSystem: pick.system.name, referenceDistance: 30, sphere: true }),
    shell: () => ({ referenceSystem: pick.system.name, referenceDistanceMin: 10, referenceDistance: 20 }),
    'reference distance over 30': () => ({ referenceSystem: pick.system.name, referenceDistance: 31 }),
    'shell wider than 10': () => ({
      referenceSystem: pick.system.name,
      referenceDistanceMin: 5,
      referenceDistance: 16,
    }),
    'minimal with history': () => ({ name: pick.system.name, minimal: true, count: 1 }),
  }
  for (const [label, query] of Object.entries(cases)) {
    it(label, async () => {
      expect(await get(url, query())).toMatchSnapshot()
    })
  }
})

describe('GET /api/ebgs/v6/installations', () => {
  const url = '/api/ebgs/v6/installations'
  const installation = () => {
    const first = ctx.fixtures.installations[0]
    if (!first) throw new Error('The fixtures have no installations')
    return first as { _id: string; name: string; system_id: string; controlling_minor_faction_id: string }
  }
  const cases = {
    'no parameters': () => ({}),
    'by name': () => ({ name: installation().name }),
    'by id': () => ({ id: installation()._id }),
    'by systemId': () => ({ systemId: installation().system_id }),
    'by factionId': () => ({ factionId: installation().controlling_minor_faction_id }),
    'no match': () => ({ name: 'No Such Installation' }),
    'invalid id': () => ({ id: 'nope' }),
  }
  for (const [label, query] of Object.entries(cases)) {
    it(label, async () => {
      expect(await get(url, query())).toMatchSnapshot()
    })
  }

  it('finds a system by name in any case, and gives each conflict owner', async () => {
    const system = ctx.fixtures.systems.find((s) => s._id === installation().system_id)
    const res = await get(url, { system: String(system?.name).toUpperCase() })
    expect(res.status).toBe(200)
    expect(res.body.total).toBeGreaterThan(0)
    const docs = res.body.docs as { system_id: string; identified: boolean; controlling_minor_faction?: string }[]
    expect(docs.every((d) => d.system_id === installation().system_id)).toBe(true)
    // Learned from conflict stakes only, in the fixtures: owned, but not confirmed by a signal
    expect(docs.every((d) => !d.identified && d.controlling_minor_faction !== undefined)).toBe(true)
  })

  it('leaves out an installation that turned out to be a station of its system', async () => {
    // Kolmogorov City was a conflict stake in Kali before anyone docked there
    const stake = ctx.fixtures.installations.find((i) => i.name_lower === 'kolmogorov city')
    expect(stake).toBeDefined()
    expect(ctx.fixtures.stations.some((s) => s.name_lower === 'kolmogorov city')).toBe(true)
    const res = await get(url, { id: stake?._id })
    expect(res.body.total).toBe(0)
  })
})

describe('GET /api/ebgs/v6/stations', () => {
  const url = '/api/ebgs/v6/stations'
  const cases = {
    'no parameters': () => ({}),
    'by name': () => ({ name: pick.station.name }),
    'by id': () => ({ id: pick.station._id }),
    beginsWith: () => ({ beginsWith: pick.station.name.slice(0, 2) }),
    'by system': () => ({ system: pick.station.system }),
    'by type': () => ({ type: pick.station.type }),
    'by economy': () => ({ economy: pick.station.economy }),
    'by allegiance': () => ({ allegiance: pick.station.allegiance }),
    'by government': () => ({ government: pick.station.government }),
    'by state': () => ({ state: pick.station.state }),
    'history window': () => ({ name: pick.station.name, timeMin: pick.timeMin, timeMax: pick.timeMax }),
    'no match': () => ({ name: 'No Such Station' }),
    'invalid id': () => ({ id: 'nope' }),
    count: () => ({ name: pick.station.name, count: 2 }),
    'by systemId': () => ({ systemId: pick.station.system_id }),
    'by faction': () => ({ faction: pick.station.controlling_minor_faction_cased }),
    'by factionId': () => ({ factionId: pick.station.controlling_minor_faction_id }),
  }
  for (const [label, query] of Object.entries(cases)) {
    it(label, async () => {
      expect(await get(url, query())).toMatchSnapshot()
    })
  }

  it('finds the stations a faction controls, by name in any case or by id (#375)', async () => {
    const factionId = pick.station.controlling_minor_faction_id as string
    const expected = new Set(
      ctx.fixtures.stations.filter((s) => s.controlling_minor_faction_id === factionId).map((s) => s._id as string),
    )
    expect(expected.size).toBeGreaterThan(0)
    const matches = async (query: Record<string, unknown>) => {
      const res = await get(url, query)
      expect(res.status).toBe(200)
      const docs = res.body.docs as { _id: string }[]
      expect(docs.every((d) => expected.has(d._id))).toBe(true)
      return res.body.total as number
    }
    expect(await matches({ faction: String(pick.station.controlling_minor_faction_cased).toUpperCase() })).toBe(
      expected.size,
    )
    expect(await matches({ factionId })).toBe(expected.size)
    // factionId takes the place of faction
    expect(await matches({ factionId, faction: 'No Such Faction' })).toBe(expected.size)
    // A well-formed id that names no faction matches nothing; a malformed one is refused
    expect(await matches({ factionId: '0'.repeat(24) })).toBe(0)
    expect((await get(url, { factionId: 'nope' })).status).toBe(400)
  })
})

describe('limit: results per page', () => {
  it('pages by 10, 25 or 50 on every list', async () => {
    for (const url of ['/api/ebgs/v6/factions', '/api/ebgs/v6/systems', '/api/ebgs/v6/stations']) {
      for (const limit of [10, 25, 50]) {
        const res = await get(url, { beginsWith: '', page: 1, limit })
        expect(res.status, `${url} limit=${String(limit)}`).toBe(200)
        expect(res.body.limit).toBe(limit)
        expect(res.body.docs).toHaveLength(Math.min(limit, res.body.total))
        expect(res.body.pages).toBe(Math.ceil(res.body.total / limit) || 1)
      }
      // The second page of 25 starts where the first ended
      const second = await get(url, { beginsWith: '', page: 2, limit: 25 })
      expect(second.body.pagingCounter).toBe(26)
    }
    const installations = await get('/api/ebgs/v6/installations', { systemId: pick.system._id, limit: 50 })
    expect(installations.body.limit).toBe(50)
  })

  it('refuses other sizes, and a large page with history or details', async () => {
    const url = '/api/ebgs/v6/factions'
    expect((await get(url, { name: pick.faction.name, limit: 20 })).status).toBe(400)
    expect((await get(url, { name: pick.faction.name, limit: 25, count: 2 })).status).toBe(400)
    expect((await get(url, { name: pick.faction.name, limit: 25, systemDetails: true })).status).toBe(400)
    expect((await get(url, { name: pick.faction.name, limit: 10, count: 2 })).status).toBe(200)
    expect(
      (await get('/api/ebgs/v6/systems', { name: pick.system.name, limit: 50, factionDetails: true })).status,
    ).toBe(400)
    expect(
      (await get('/api/ebgs/v6/stations', { name: pick.station.name, limit: 50, timeMin: pick.timeMin })).status,
    ).toBe(400)
  })
})

describe('GET /api/ebgs/v6/stations sort', () => {
  const url = '/api/ebgs/v6/stations'
  const GROUPS: Record<string, number> = {
    coriolis: 1,
    orbis: 1,
    ocellus: 1,
    outpost: 1,
    dodec: 1,
    asteroidbase: 1,
    bernal: 1,
    megaship: 1,
    crateroutpost: 2,
    craterport: 2,
    surfacestation: 2,
    onfootsettlement: 3,
  }
  // Text compares as the database orders it (its collation), not as JavaScript would
  async function textRanks(column: 'name_lower' | 'controlling_minor_faction'): Promise<Map<string, number>> {
    const rows = await ctx.db.selectFrom('stations').select(['_id', column]).orderBy(column).orderBy('_id').execute()
    const ranks = new Map<string, number>()
    let rank = 0
    let previous: unknown = Symbol('none')
    for (const row of rows) {
      if (row[column] !== previous) rank++
      previous = row[column]
      ranks.set(row._id, row[column] === null ? Number.POSITIVE_INFINITY : rank)
    }
    return ranks
  }
  async function all(sort: string, order: string): Promise<string[]> {
    const res = await get(url, { beginsWith: '', page: 1, limit: 50, sort, order })
    expect(res.status).toBe(200)
    expect(res.body.total).toBeLessThanOrEqual(50)
    return (res.body.docs as { _id: string }[]).map((d) => d._id)
  }

  it('sorts by name, type, owner or distance, either way, by name within each', async () => {
    const name = await textRanks('name_lower')
    const owner = await textRanks('controlling_minor_faction')
    const stations = ctx.fixtures.stations
    const byName = (s: FixtureRow): number => name.get(s._id) ?? 0
    const keys: Record<'name' | 'type' | 'owner' | 'distance', (s: FixtureRow) => number> = {
      name: byName,
      type: (s) => GROUPS[s.type ?? ''] ?? 4,
      owner: (s) => owner.get(s._id) ?? 0,
      distance: (s) => s.distance_from_star ?? Number.POSITIVE_INFINITY,
    }
    expect(
      new Set(stations.map((s) => keys.type(s))).size,
      'the fixtures have several kinds of station',
    ).toBeGreaterThan(1)
    for (const [sort, key] of Object.entries(keys)) {
      for (const order of ['asc', 'desc']) {
        const sign = order === 'desc' ? -1 : 1
        // Missing values (infinite keys) last either way; then by name, ascending unless sorting by name
        const expected = [...stations]
          .sort((a, b) => {
            const [ka, kb] = [key(a), key(b)]
            if (ka !== kb) {
              if (ka === Number.POSITIVE_INFINITY) return 1
              if (kb === Number.POSITIVE_INFINITY) return -1
              return sign * (ka - kb)
            }
            return byName(a) - byName(b) || String(a._id).localeCompare(String(b._id))
          })
          .map((s) => s._id as string)
        expect(await all(sort, order), `${sort} ${order}`).toEqual(expected)
      }
    }
  })

  it('refuses an unknown order', async () => {
    expect((await get(url, { systemId: pick.station.system_id, sort: 'economy' })).status).toBe(400)
    expect((await get(url, { systemId: pick.station.system_id, sort: 'name', order: 'up' })).status).toBe(400)
  })
})

describe('contains: a name search anywhere in the name (#239)', () => {
  const kinds = [
    ['factions', () => ctx.fixtures.factions],
    ['systems', () => ctx.fixtures.systems],
    ['stations', () => ctx.fixtures.stations],
  ] as const
  for (const [kind, rows] of kinds) {
    it(`finds ${kind} by text inside the name, in any case`, async () => {
      const names = rows().map((r) => r.name_lower as string)
      // The last word of a name with several, so the match is not at the start
      const word = names.flatMap((n) => n.split(' ').slice(1)).find((w) => w.length >= 4 && /^[a-z]+$/.test(w))
      if (!word) throw new Error(`No ${kind} name with a second word`)
      const expected = names.filter((n) => n.includes(word)).length
      const res = await get(`/api/ebgs/v6/${kind}`, { contains: word.toUpperCase() })
      expect(res.status).toBe(200)
      expect(res.body.total).toBe(expected)
      for (const doc of res.body.docs as { name_lower: string }[]) expect(doc.name_lower).toContain(word)
      expect(names.some((n) => n.includes(word) && !n.startsWith(word))).toBe(true)
    })
  }

  it('takes LIKE wildcards literally, needs 3 characters, and combines with beginsWith', async () => {
    expect((await get('/api/ebgs/v6/factions', { contains: '%%%' })).body.total).toBe(0)
    expect((await get('/api/ebgs/v6/factions', { contains: '___' })).body.total).toBe(0)
    expect((await get('/api/ebgs/v6/factions', { contains: 'ab' })).status).toBe(400)
    const name = pick.faction.name_lower as string
    const middle = name.slice(1, 4)
    const both = await get('/api/ebgs/v6/factions', { contains: middle, beginsWith: name.slice(0, 1) })
    const expected = ctx.fixtures.factions.filter(
      (f) => (f.name_lower as string).includes(middle) && (f.name_lower as string).startsWith(name.slice(0, 1)),
    ).length
    expect(both.body.total).toBe(expected)
  })
})

describe('GET /api/ebgs/v6/expansion-targets (#109)', () => {
  const url = '/api/ebgs/v6/expansion-targets'
  const source = () => first(ctx.fixtures.systems.filter((s) => s.name === 'Wolf 629'))
  /** The fixture systems the controller of Wolf 629 could expand to, by id, and whether each is extended */
  const expected = () => {
    const from = source()
    const factionId = from.controlling_minor_faction_id as string
    const present = new Set(
      ctx.fixtures.faction_presence.filter((p) => p.faction_id === factionId).map((p) => p.system_id as string),
    )
    const out = new Map<string, boolean>()
    for (const s of ctx.fixtures.systems) {
      if (s._id === from._id || s.x === null || !Number(s.population) || present.has(s._id as string)) continue
      const axis = Math.max(Math.abs(s.x - from.x), Math.abs(s.y - from.y), Math.abs(s.z - from.z))
      if (axis <= 30) out.set(s._id as string, axis > 20)
    }
    return out
  }

  it('lists the populated systems in the 30 ly cube the controller is not in, nearest first', async () => {
    const res = await get(url, { system: 'WOLF 629' })
    expect(res.status).toBe(200)
    expect(res.body.system).toEqual({ _id: source()._id, name: 'Wolf 629' })
    expect(res.body.faction._id).toBe(source().controlling_minor_faction_id)
    expect([res.body.range, res.body.extendedRange]).toEqual([20, 30])
    const targets = res.body.targets as { _id: string; distance: number; extended: boolean }[]
    expect(new Map(targets.map((t) => [t._id, t.extended]))).toEqual(expected())
    expect(targets.some((t) => t.extended) && targets.some((t) => !t.extended)).toBe(true)
    const distances = targets.map((t) => t.distance)
    expect(distances).toEqual([...distances].sort((a, b) => a - b))
    expect(res.body.likely.extended).toBe(false)
    expect(res).toMatchSnapshot()
  })

  it('takes the system and faction by id', async () => {
    const byName = await get(url, { system: 'Wolf 629' })
    const byId = await get(url, { systemId: source()._id, factionId: source().controlling_minor_faction_id })
    expect(byId.body).toEqual(byName.body)
  })

  describe('after the faction retreated from a target', () => {
    let retreatId: string | undefined
    let retreatedFrom: string | undefined
    beforeAll(async () => {
      const first20 = (await get(url, { system: 'Wolf 629' })).body.likely as { _id: string }
      retreatedFrom = first20._id
      const row = await ctx.db
        .insertInto('faction_history')
        .values({
          faction_id: source().controlling_minor_faction_id,
          system_id: retreatedFrom as never,
          updated_at: new Date(pick.timeMin),
          influence: 0,
          state: 'none',
          left: true,
        })
        .returning('_id')
        .executeTakeFirstOrThrow()
      retreatId = row._id
    })
    afterAll(async () => {
      if (retreatId) await ctx.db.deleteFrom('faction_history').where('_id', '=', retreatId).execute()
    })

    it('marks it retreated and prefers a target it never left', async () => {
      const res = await get(url, { system: 'Wolf 629' })
      const targets = res.body.targets as { _id: string; retreated: boolean; extended: boolean; invasion: boolean }[]
      expect(targets.find((t) => t._id === retreatedFrom)?.retreated).toBe(true)
      expect(targets.filter((t) => t.retreated)).toHaveLength(1)
      const fresh = targets.find((t) => !t.extended && !t.retreated)
      expect(res.body.likely._id).toBe(fresh ? fresh._id : retreatedFrom)
    })
  })

  it('needs a system, and answers 404 for an unknown system or faction', async () => {
    expect((await get(url, {})).status).toBe(400)
    expect((await get(url, { system: 'No Such System' })).status).toBe(404)
    expect((await get(url, { system: 'Wolf 629', faction: 'No Such Faction' })).status).toBe(404)
    expect((await get(url, { systemId: 'not-an-id' })).status).toBe(400)
  })
})

describe('GET /api/ebgs/v6/ticks', () => {
  const url = '/api/ebgs/v6/ticks'
  it('latest tick', async () => {
    expect(await get(url, {})).toMatchSnapshot()
  })
  it('window', async () => {
    expect(await get(url, { timeMin: pick.timeMin, timeMax: pick.timeMax })).toMatchSnapshot()
  })
  it('timeMin only', async () => {
    expect(await get(url, { timeMin: pick.timeMin })).toMatchSnapshot()
  })
  it('rejects a timeMin that is not a number', async () => {
    const res = await get(url, { timeMin: 'yesterday' })
    expect(res).toEqual({ status: 400, body: { message: 'query parameter "timeMin" must be integer', error: {} } })
  })
})

describe('GET /api/ebgs/v6/ticks with backfilled ticks', () => {
  // tick_listener backfills old ticks: their updated_at is when they were stored. The window
  // must follow when the tick happened.
  const old: { time: Date; updated_at?: Date; _id?: string } = { time: new Date('2018-11-04T20:00:25Z') }
  beforeAll(async () => {
    // Stored inside the recent window used by the other tick tests
    old.updated_at = new Date(pick.timeMax - 60_000)
    const row = await ctx.db
      .insertInto('ticks')
      .values({ time: old.time, updated_at: old.updated_at })
      .returning('_id')
      .executeTakeFirstOrThrow()
    old._id = row._id
  })
  afterAll(async () => {
    if (old._id) await ctx.db.deleteFrom('ticks').where('_id', '=', old._id).execute()
  })

  it('leaves an old tick out of a recent window', async () => {
    const res = await get('/api/ebgs/v6/ticks', { timeMin: pick.timeMin, timeMax: pick.timeMax })
    expect(res.status).toBe(200)
    expect(res.body.map((t: { _id: string }) => t._id)).not.toContain(String(old._id))
  })

  it('finds it in a window around when it happened', async () => {
    const res = await get('/api/ebgs/v6/ticks', {
      timeMin: Date.parse('2018-11-04T00:00:00Z'),
      timeMax: Date.parse('2018-11-05T00:00:00Z'),
    })
    expect(res.status).toBe(200)
    expect(res.body).toEqual([
      { _id: String(old._id), time: '2018-11-04T20:00:25.000Z', updated_at: old.updated_at?.toISOString() },
    ])
  })

  it('finds it from timeMax alone (the week before)', async () => {
    const res = await get('/api/ebgs/v6/ticks', { timeMax: Date.parse('2018-11-08T00:00:00Z') })
    expect(res.body.map((t: { _id: string }) => t._id)).toEqual([String(old._id)])
  })
})

describe('GET /api/ingameids', () => {
  it('all', async () => {
    expect(await get('/api/ingameids/all', {})).toMatchSnapshot()
  })
  for (const entity of [
    'state',
    'superpower',
    'economy',
    'government',
    'security',
    'station',
    'happiness',
    'unknown',
    'constructor',
  ]) {
    it(entity, async () => {
      expect(await get(`/api/ingameids/${entity}`, {})).toMatchSnapshot()
    })
  }
})

describe('GET /health', () => {
  it('reports the database up (Redis is off in tests) and is never cached', async () => {
    const res = await request(ctx.app).get('/health')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).toEqual({ database: 'up', redis: 'disabled' })
  })
})

describe('carryForward', () => {
  type Row = FixtureRow
  const time = (r: Row) => Date.parse(r.updated_at as string)
  const later = (a: Row, b: Row) => time(a) - time(b) || String(a._id).localeCompare(String(b._id))

  /** The last entry before `from` in each group, leaving out one marked left */
  function lastBefore(rows: Row[], from: number, groupOf: (r: Row) => string, keys: Set<string>): string[] {
    const last = new Map<string, Row>()
    for (const r of rows) {
      if (time(r) >= from || !keys.has(groupOf(r))) continue
      const known = last.get(groupOf(r))
      if (!known || later(r, known) > 0) last.set(groupOf(r), r)
    }
    return [...last.values()].filter((r) => !r.left).map((r) => String(r._id))
  }

  /** A window that starts between the first and last entries of a faction in one system */
  function factionWindow() {
    const byPair = Map.groupBy(ctx.fixtures.faction_history, (r) => `${String(r.faction_id)}:${String(r.system_id)}`)
    const pair = [...byPair.values()].find((rows) => new Set(rows.map(time)).size > 1)
    if (!pair) throw new Error('the fixtures need a faction with two entries in one system')
    const times = pair.map(time).sort((a, b) => a - b)
    return { factionId: String(pair[0]?.faction_id), from: Math.floor(((times[0] ?? 0) + (times.at(-1) ?? 0)) / 2) }
  }

  it('starts a faction’s history with its last entry before the window in each system', async () => {
    const { factionId, from } = factionWindow()
    const query = { id: factionId, timeMin: from, timeMax: pick.timeMax }
    const plain = (await get('/api/ebgs/v6/factions', query)).body.docs[0].history as Row[]
    const carried = (await get('/api/ebgs/v6/factions', { ...query, carryForward: true })).body.docs[0].history as Row[]

    const own = ctx.fixtures.faction_history.filter((r) => r.faction_id === factionId)
    const systems = new Set([
      ...ctx.fixtures.faction_presence.filter((p) => p.faction_id === factionId).map((p) => String(p.system_id)),
      ...own.filter((r) => time(r) >= from).map((r) => String(r.system_id)),
    ])
    const expected = lastBefore(own, from, (r) => String(r.system_id), systems)
    expect(expected.length).toBeGreaterThan(0)

    const before = carried.filter((r) => Date.parse(r.updated_at as string) < from)
    expect(before.map((r) => r._id).sort()).toEqual(expected.sort())
    // Carried entries first, oldest first; then exactly the window
    expect(carried.slice(0, before.length)).toEqual(before)
    expect(carried.slice(before.length)).toEqual(plain)
    expect(plain.every((r) => Date.parse(r.updated_at as string) >= from)).toBe(true)
  })

  it('starts a system’s history and its factions’ history with their last entries before the window', async () => {
    const byPair = Map.groupBy(ctx.fixtures.faction_history, (r) => `${String(r.faction_id)}:${String(r.system_id)}`)
    const pair = [...byPair.values()].find((rows) => new Set(rows.map(time)).size > 1)
    if (!pair) throw new Error('the fixtures need a faction with two entries in one system')
    const systemId = String(pair[0]?.system_id)
    const times = pair.map(time).sort((a, b) => a - b)
    const from = Math.floor(((times[0] ?? 0) + (times.at(-1) ?? 0)) / 2)
    const query = { id: systemId, timeMin: from, timeMax: pick.timeMax, factionHistory: true }
    const plain = (await get('/api/ebgs/v6/systems', query)).body.docs[0]
    const carried = (await get('/api/ebgs/v6/systems', { ...query, carryForward: true })).body.docs[0]

    const ownSystem = ctx.fixtures.system_history.filter((r) => r.system_id === systemId)
    const systemExpected = lastBefore(ownSystem, from, () => 'system', new Set(['system']))
    const factions = ctx.fixtures.faction_history.filter((r) => r.system_id === systemId)
    const keys = new Set([
      ...ctx.fixtures.faction_presence.filter((p) => p.system_id === systemId).map((p) => String(p.faction_id)),
      ...factions.filter((r) => time(r) >= from).map((r) => String(r.faction_id)),
    ])
    const factionExpected = lastBefore(factions, from, (r) => String(r.faction_id), keys)
    expect(factionExpected.length).toBeGreaterThan(0)

    for (const [field, expected] of [
      ['history', systemExpected],
      ['faction_history', factionExpected],
    ] as const) {
      const list = carried[field] as Row[]
      const before = list.filter((r) => Date.parse(r.updated_at as string) < from)
      expect(before.map((r) => r._id).sort(), field).toEqual([...expected].sort())
      expect(list.slice(before.length), field).toEqual(plain[field])
    }
    // Carried faction entries name their faction, as the window's do
    expect((carried.faction_history as Row[])[0]?.faction_name).toEqual(expect.any(String))
  })

  it('changes nothing with count, or when false', async () => {
    const { factionId, from } = factionWindow()
    const counted = { id: factionId, count: 2 }
    expect((await get('/api/ebgs/v6/factions', { ...counted, carryForward: true })).body).toEqual(
      (await get('/api/ebgs/v6/factions', counted)).body,
    )
    const windowed = { id: factionId, timeMin: from, timeMax: pick.timeMax }
    expect((await get('/api/ebgs/v6/factions', { ...windowed, carryForward: false })).body).toEqual(
      (await get('/api/ebgs/v6/factions', windowed)).body,
    )
  })

  it('refuses a value that is not true or false', async () => {
    expect(
      (await get('/api/ebgs/v6/factions', { name: pick.faction.name, timeMin: 1, carryForward: 'yes' })).status,
    ).toBe(400)
  })
})

describe('API docs', () => {
  it('serves the OpenAPI document', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/openapi.json')
    expect(res.status).toBe(200)
    expect(res.body.openapi).toMatch(/^3\.1\./)
    // The committed spec names elitebgs.app; each installation serves its own PUBLIC_URL
    const { servers, info, ...rest } = res.body
    expect({ ...rest, servers: spec.servers, info: spec.info }).toEqual(spec)
    const specInfo = spec.info
    expect(servers).toEqual([{ url: 'https://bgs.example.test/api', description: 'This installation' }])
    expect(info).toEqual({ ...specInfo, termsOfService: 'https://bgs.example.test/about/termsandconditions' })
  })
  it('sends Discord the callback under PUBLIC_URL', async () => {
    const res = await request(ctx.app).get('/auth/discord')
    expect(res.status).toBe(302)
    const target = new URL(res.headers.location ?? '')
    expect(target.origin).toBe('https://discord.com')
    expect(target.searchParams.get('redirect_uri')).toBe('https://bgs.example.test/auth/discord/callback')
  })
  it('refuses a Discord callback whose state is not the one it sent (login CSRF)', async () => {
    const agent = request.agent(ctx.app)
    const start = await agent.get('/auth/discord')
    const state = new URL(start.headers.location ?? '').searchParams.get('state')
    expect(state).toMatch(/^[\w-]{16,}$/)
    // Another site's code and state, or none: refused before any call to Discord
    for (const query of [{ code: 'x', state: 'forged' }, { code: 'x' }]) {
      const res = await agent.get('/auth/discord/callback').query(query)
      expect(res.status).toBe(302)
      expect(res.headers.location).toBe('/')
      expect((await agent.get('/auth/check')).body).toBe(false)
    }
    // Without the session that holds the state, even the right one is refused
    const res = await request(ctx.app).get('/auth/discord/callback').query({ code: 'x', state })
    expect(res.headers.location).toBe('/')
  })
  it('serves the docs page', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/docs/')
    expect(res.status).toBe(200)
    expect(res.text).toContain('swagger-ui')
  })
  it('documents exactly the public routes the server serves', async () => {
    // Imported here, once the app has started with the test environment
    const [{ router: v6 }, { router: charts }, { router: ingameIds }] = await Promise.all([
      import('../src/routes/elite_bgs_api/v6/index.ts'),
      import('../src/routes/chart_generator.ts'),
      import('../src/routes/ingame_ids.ts'),
    ])
    interface Layer {
      route?: { path: string; methods: Record<string, boolean> }
    }
    const served = (
      [
        ['/ebgs/v6', v6],
        ['/chartgenerator', charts],
        ['/ingameids', ingameIds],
      ] as const
    ).flatMap(([prefix, router]) =>
      (router as unknown as { stack: Layer[] }).stack.flatMap((layer) =>
        layer.route
          ? Object.keys(layer.route.methods).map(
              (method) => `${method} ${prefix}${layer.route?.path.replace(/:(\w+)/g, '{$1}') ?? ''}`,
            )
          : [],
      ),
    )
    const documented = Object.entries(spec.paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method} ${path}`),
    )
    expect(documented.sort()).toEqual(served.sort())
  })
})

describe('versions', () => {
  it('uses Semantic Versioning, with only the major in the paths', () => {
    expect(spec.info.version).toMatch(/^6\.\d+\.\d+$/)
    for (const p of Object.keys(spec.paths).filter((p) => p.startsWith('/ebgs/'))) {
      expect(p).toMatch(/^\/ebgs\/v6\//)
    }
  })
  it('reports the full version on API responses', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/ticks')
    expect(res.headers['api-version']).toBe(spec.info.version)
  })
  it('does not serve v5', async () => {
    for (const path of ['/api/ebgs/v5/factions?name=x', '/api/ebgs/v5/openapi.json', '/api/ebgs/v5/api-docs.json']) {
      const res = await request(ctx.app).get(path)
      expect(res.status, path).toBe(410)
      expect(res.body.message, path).toContain('/api/ebgs/v6')
    }
  })
})

describe('contract check', () => {
  it('rejects fields the spec does not list', () => {
    const errors = checkResponse('listTicks', 200, [
      {
        _id: '6b26f2406a7c9c7dea7be56d',
        time: '2026-11-23T17:02:47.000Z',
        updated_at: '2026-11-23T17:02:47.000Z',
        x: 1,
      },
    ])
    expect(errors?.[0]?.keyword).toBe('additionalProperties')
  })
})

describe('public API headers', () => {
  it('allows any origin and reports the rate limit', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/ticks').set('Origin', 'https://example.org')
    expect(res.headers['access-control-allow-origin']).toBe('*')
    expect(res.headers['ratelimit-policy']).toMatch(/^"api"; q=\d+; w=60/)
    expect(res.headers.ratelimit).toMatch(/^"api"; r=\d+; t=\d+/)
    // Browsers only let scripts read these when they are exposed
    expect(res.headers['access-control-expose-headers']).toBe('API-Version,RateLimit,RateLimit-Policy,Retry-After')
  })
  it('keeps CORS headers on 400 responses', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/factions?page=x').set('Origin', 'https://example.org')
    expect(res.status).toBe(400)
    expect(res.headers['access-control-allow-origin']).toBe('*')
  })
})

describe('unknown routes', () => {
  it('returns 404', async () => {
    const res = await request(ctx.app).get('/api/ebgs/v6/nothing-here')
    expect(res.status).toBe(404)
  })
})
