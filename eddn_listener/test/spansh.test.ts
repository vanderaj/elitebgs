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

// Converting Spansh dump records into the journal messages the listener stores. The
// fixture is a real record (a large colonisation hub, NGC 6357 Sector BQ-Y d146, from the
// 2026-12-19 galaxy_populated dump) with markets, shipyards and outfitting removed.

import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { marketMessageSchema, outfittingMessageSchema, shipyardMessageSchema } from '../src/eddn/messages.ts'

import {
  parseLine,
  powerplayTime,
  toDockMessages,
  toJumpMessage,
  toStockMessages,
  type JumpResult,
  type SpanshRecord,
  type UnknownValues,
} from '../src/spansh/convert.ts'

/** The message of a record that converts, failing the test when it is skipped. */
function jumpOf(result: JumpResult): Extract<JumpResult, { message: unknown }> {
  if ('skip' in result) throw new Error(`Skipped: ${result.skip}`)
  return result
}

const record = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'spansh-ngc-6357-sector-bq-y-d146.json'), 'utf8'),
) as SpanshRecord & { factions: NonNullable<SpanshRecord['factions']> }

describe('Spansh system records', () => {
  it('become FSDJump messages with journal symbols and keys', () => {
    const unknown: UnknownValues = {}
    const { message, header } = jumpOf(toJumpMessage(record, unknown))
    expect(unknown).toEqual({})
    expect(header.softwareName).toBe('Spansh import')
    expect(message).toMatchObject({
      event: 'FSDJump',
      timestamp: record.timestamps?.factions,
      StarSystem: 'NGC 6357 Sector BQ-Y d146',
      SystemAddress: record.id64,
      SystemGovernment: '$government_Democracy;',
      SystemSecurity: '$system_security_high;',
      SystemEconomy: '$economy_Agri;',
      SystemSecondEconomy: '$economy_HighTech;',
      SystemAllegiance: 'Federation',
      Population: record.population,
      SystemFaction: { Name: 'Explorers of Nabudis', FactionState: 'None' },
      Conflicts: [],
    })
    expect(message.Factions).toHaveLength(3)
    expect(message.Factions.find((f) => f.Name === 'Ice Storm Squadron')).toEqual({
      Name: 'Ice Storm Squadron',
      FactionState: 'None',
      Government: 'Corporate',
      Allegiance: 'Federation',
      Influence: 0.216684,
      Happiness: '',
      ActiveStates: [],
      PendingStates: [{ State: 'Expansion', Trend: 0 }],
      RecoveringStates: [],
    })
  })

  it('maps display names that differ from the journal keys', () => {
    const variant = structuredClone(record)
    variant.security = 'Low Criminal'
    variant.government = 'Prison Colony'
    const first = variant.factions[0]
    if (!first) throw new Error('The fixture has no factions')
    first.state = 'Terrorist Attack'
    first.activeStates = [{ state: 'Civil War' }]
    const { message } = jumpOf(toJumpMessage(variant))
    expect(message.SystemSecurity).toBe('$galaxy_map_security_low_criminal;')
    expect(message.SystemGovernment).toBe('$government_PrisonColony;')
    const faction = message.Factions.find((f) => f.Name === first.name)
    expect(faction?.FactionState).toBe('Terrorism')
    expect(faction?.ActiveStates).toEqual([{ State: 'CivilWar' }])
  })

  it('reports values it cannot map instead of guessing', () => {
    const variant = structuredClone(record)
    variant.government = 'Robocracy'
    const unknown: UnknownValues = {}
    expect(toJumpMessage(variant, unknown)).toEqual({ skip: 'unknown-system-value' })
    expect(unknown).toEqual({ 'system government: Robocracy': 1 })
  })

  it('leaves out non-BGS factions and skips systems without factions', () => {
    const variant = structuredClone(record)
    variant.factions.push({
      name: 'Pilots Federation Local Branch',
      allegiance: 'Pilots Federation',
      government: 'Democracy',
      influence: 0,
      state: 'None',
    })
    expect(jumpOf(toJumpMessage(variant)).message.Factions.map((f) => f.Name)).not.toContain(
      'Pilots Federation Local Branch',
    )
    expect(toJumpMessage({ ...record, factions: [] })).toEqual({ skip: 'no-factions' })
  })

  it('skips prison megaship systems, which have no BGS', () => {
    // As Omega Sector OD-S b4-0 appears in the dump: a minor faction listed, but the
    // megaship's operator in control and government "Prison"
    const prison = {
      ...record,
      government: 'Prison',
      controllingFaction: { name: 'Independent Detention Foundation' },
      factions: record.factions.slice(0, 1),
    }
    const unknown: UnknownValues = {}
    expect(toJumpMessage(prison, unknown)).toEqual({ skip: 'prison megaship' })
    expect(unknown).toEqual({})
  })
})

describe('Spansh PowerPlay values', () => {
  it('go into the jump message as the journal names them, with their own time', () => {
    const powered = {
      ...structuredClone(record),
      timestamps: { factions: '2026-12-18T07:16:02Z', powerState: '2026-12-18T20:07:25Z' },
      controllingPower: 'Edmund Mahon',
      powers: ['Edmund Mahon', 'Yuri Grom'],
      powerState: 'Fortified',
      powerStateControlProgress: 0.42,
      powerStateReinforcement: 1200,
      powerStateUndermining: 300,
    }
    expect(jumpOf(toJumpMessage(powered)).message).toMatchObject({
      ControllingPower: 'Edmund Mahon',
      Powers: ['Edmund Mahon', 'Yuri Grom'],
      PowerplayState: 'Fortified',
      PowerplayStateControlProgress: 0.42,
      PowerplayStateReinforcement: 1200,
      PowerplayStateUndermining: 300,
    })
    expect(powerplayTime(powered)).toBe('2026-12-18T20:07:25Z')

    const contested = {
      ...structuredClone(record),
      powers: ['Li Yong-Rui', 'Pranav Antal'],
      powerState: 'Unoccupied',
      powerConflictProgress: [
        { power: 'Li Yong-Rui', progress: 0.35 },
        { power: 'Pranav Antal', progress: 0.31 },
      ],
    }
    expect(jumpOf(toJumpMessage(contested)).message.PowerplayConflictProgress).toEqual([
      { Power: 'Li Yong-Rui', ConflictProgress: 0.35 },
      { Power: 'Pranav Antal', ConflictProgress: 0.31 },
    ])
  })

  it('are absent outside PowerPlay, timed by the faction data', () => {
    const { message } = jumpOf(toJumpMessage(record))
    expect(Object.keys(message).filter((key) => key.includes('ower'))).toEqual([])
    expect(powerplayTime(record)).toBe('2026-12-18T07:16:02Z')
  })
})

describe('Spansh station records', () => {
  const { messages, skipped } = toDockMessages(record)
  // Docked-like messages for stations; ApproachSettlement-like ones for settlements without a type
  const docked = messages.flatMap((m) => ('StationType' in m.message ? [m.message] : []))
  const settlements = messages.flatMap((m) => ('StationType' in m.message ? [] : [m.message]))
  function byName(name: string) {
    const found = docked.find((m) => m.StationName === name)
    if (!found) throw new Error(`No station ${name}`)
    return found
  }

  it('skip carriers and colonisation depots', () => {
    expect(skipped).toEqual({
      'type Drake-Class Carrier': 8,
      'type Space Construction Depot': 3,
      'type Planetary Construction Depot': 2,
      'under construction': 1,
    })
    expect(docked).toHaveLength(18)
    expect(docked.every((m) => m.event === 'Docked')).toBe(true)
  })

  it('import surface settlements without a type as approach messages, with no type or distance', () => {
    expect(settlements.map((m) => m.Name).sort()).toEqual([
      'Dornier Sanctuary',
      'Garden Horizons',
      'Hasse Depot',
      'Lerner Enterprise',
    ])
    const garden = settlements.find((m) => m.Name === 'Garden Horizons')
    expect(garden).toMatchObject({
      event: 'ApproachSettlement',
      StationFaction: { Name: 'Explorers of Nabudis' },
      StationGovernment: '$government_Democracy;',
      StationEconomy: '$economy_Refinery;',
    })
    expect(garden).not.toHaveProperty('StationType')
    expect(garden).not.toHaveProperty('DistFromStarLS')
  })

  it('skip colonisation sites listed by name, whatever their government', () => {
    const forge = record.stations?.find((s) => s.name === 'Bhujerba Forge')
    if (!forge) throw new Error('No station Bhujerba Forge')
    const site = {
      ...forge,
      id: 9,
      name: 'Planetary Construction Site: Bockarie Constructions',
      government: 'Corporate',
    }
    const result = toDockMessages({ ...record, bodies: [], stations: [site] })
    expect(result.messages).toEqual([])
    expect(result.skipped).toEqual({ 'under construction': 1 })
  })

  it('turn economy percentages into journal proportions, keeping every economy', () => {
    const forge = byName('Bhujerba Forge')
    expect(forge.StationType).toBe('Dodec')
    expect(forge.StationEconomy).toBe('$economy_Refinery;')
    expect(forge.StationEconomies).toEqual([
      { Name: '$economy_Agri;', Proportion: 3.05 },
      { Name: '$economy_HighTech;', Proportion: 0.3 },
      { Name: '$economy_Industrial;', Proportion: 0.25 },
      { Name: '$economy_Military;', Proportion: 0.2 },
      { Name: '$economy_Refinery;', Proportion: 7.8 },
      { Name: '$economy_Terraforming;', Proportion: 1.8 },
      { Name: '$economy_Tourism;', Proportion: 0.05 },
    ])
  })

  it('use journal service names and the owner faction', () => {
    const forge = byName('Bhujerba Forge')
    expect(forge.StationServices).toEqual(expect.arrayContaining(['dock', 'commodities', 'rearm', 'searchrescue']))
    expect(forge.StationServices).not.toContain('Market')
    // A finished starport's colonisation contact, not a depot's construction service
    expect(forge.StationServices).toContain('registeringcolonisation')
    expect(forge.StationServices).not.toContain('colonisationcontribution')
    expect(forge.StationFaction.Name).toBe(
      record.stations?.find((s) => s.name === 'Bhujerba Forge')?.controllingFaction,
    )
  })

  it('give planetary stations without their own distance the body distance', () => {
    const onBody = (record.bodies ?? []).flatMap((b) => (b.stations ?? []).map((s) => ({ body: b, s })))
    const withoutDistance = onBody.find(({ s }) => s.distanceToArrival === undefined && s.type)
    if (withoutDistance) {
      expect(byName(withoutDistance.s.name).DistFromStarLS).toBe(withoutDistance.body.distanceToArrival)
    }
    expect(docked.every((m) => m.DistFromStarLS > 0)).toBe(true)
  })

  it('keep megaships only when a faction of the system owns them', () => {
    const forge = record.stations?.find((s) => s.name === 'Bhujerba Forge')
    if (!forge) throw new Error('No station Bhujerba Forge')
    const megaship = (id: number, owner: string) => ({
      ...forge,
      id,
      name: `Megaship ${String(id)}`,
      type: 'Mega ship',
      controllingFaction: owner,
    })
    const first = record.factions[0]
    if (!first) throw new Error('The record has no factions')
    const owner = first.name
    const withMegaships: SpanshRecord = {
      ...record,
      bodies: [],
      factions: [...record.factions, { ...first, name: 'Independent Rescue Coalition' }],
      stations: [
        megaship(1, owner),
        megaship(2, 'Pranav Antal'), // a power's stronghold carrier
        megaship(3, 'Independent Rescue Coalition'), // listed in the system, but not a BGS owner
        megaship(4, 'Canonn Gnosis Division'),
      ],
    }
    const result = toDockMessages(withMegaships)
    expect(
      result.messages.map((m) => ('StationType' in m.message ? [m.message.StationName, m.message.StationType] : [])),
    ).toEqual([['Megaship 1', 'MegaShip']])
    expect(result.skipped).toEqual({ 'megaship not owned by a system faction': 3 })
  })
})

describe('Spansh markets, outfitting and shipyards', () => {
  // Schwabe Hub with a market, outfitting and shipyard as the dump has them (values from a
  // real station of the 2026-12-22 dump); Brom's Pride with a market not yet dated
  const withStock: SpanshRecord = {
    ...record,
    stations: (record.stations ?? []).map((s) => {
      if (s.name === 'Schwabe Hub') {
        return {
          ...s,
          market: {
            updateTime: '2026-12-20T23:42:33Z',
            commodities: [
              {
                name: 'Advanced Medicines',
                symbol: 'AdvancedMedicines',
                demand: 51811,
                supply: 0,
                buyPrice: 0,
                sellPrice: 1910,
              },
              { name: 'Gold', symbol: 'Gold', demand: 0, supply: 1200, buyPrice: 46012, sellPrice: 45800 },
            ],
            prohibitedCommodities: ['Narcotics', 'Battle Weapons', 'Unobtainium'],
          },
          outfitting: {
            updateTime: '2026-12-21T01:11:31Z',
            modules: [{ symbol: 'Asp_Scout_Armour_Grade1' }, { symbol: 'Int_Hyperdrive_Size5_Class5' }],
          },
          shipyard: { updateTime: '2026-12-20T23:42:33Z', ships: [{ symbol: 'Anaconda' }, { symbol: 'Python_NX' }] },
        }
      }
      if (s.name === "Brom's Pride") {
        return { ...s, market: { updateTime: null, commodities: [{ symbol: 'Gold', demand: 1 }] } }
      }
      return s
    }),
  }
  const { messages } = toDockMessages(withStock)
  const imported = new Set(messages.map((m) => m.message.MarketID))
  const names: Record<string, string> = { narcotics: 'basicnarcotics', 'battle weapons': 'battleweapons' }
  const stock = toStockMessages(withStock, imported, (name) => names[name.toLowerCase()])

  it('become EDDN market, outfitting and shipyard messages the listener accepts', () => {
    expect(stock.markets).toHaveLength(1)
    expect(stock.outfitting).toHaveLength(1)
    expect(stock.shipyards).toHaveLength(1)
    for (const { message } of stock.markets) expect(marketMessageSchema.safeParse(message).success).toBe(true)
    for (const { message } of stock.outfitting) expect(outfittingMessageSchema.safeParse(message).success).toBe(true)
    for (const { message } of stock.shipyards) expect(shipyardMessageSchema.safeParse(message).success).toBe(true)
    expect(stock.markets[0]?.header.softwareName).toBe('Spansh import')
  })

  it('send each commodity with no mean price or brackets, which Spansh lacks, and its stock as supply', () => {
    const market = stock.markets[0]?.message
    expect(market).toMatchObject({
      systemName: record.name,
      stationName: 'Schwabe Hub',
      marketId: 4340936195,
      timestamp: '2026-12-20T23:42:33Z',
    })
    expect(market?.commodities).toEqual([
      {
        name: 'AdvancedMedicines',
        meanPrice: 0,
        buyPrice: 0,
        stock: 0,
        stockBracket: '',
        sellPrice: 1910,
        demand: 51811,
        demandBracket: '',
      },
      {
        name: 'Gold',
        meanPrice: 0,
        buyPrice: 46012,
        stock: 1200,
        stockBracket: '',
        sellPrice: 45800,
        demand: 0,
        demandBracket: '',
      },
    ])
  })

  it('turn prohibited names into symbols, counting the names no commodity has', () => {
    expect(stock.markets[0]?.message.prohibited).toEqual(['basicnarcotics', 'battleweapons'])
    expect(stock.unknown).toEqual({ 'prohibited: Unobtainium': 1 })
  })

  it('list modules and ships by symbol, each with its own time', () => {
    expect(stock.outfitting[0]?.message).toMatchObject({
      timestamp: '2026-12-21T01:11:31Z',
      modules: ['Asp_Scout_Armour_Grade1', 'Int_Hyperdrive_Size5_Class5'],
    })
    expect(stock.shipyards[0]?.message.ships).toEqual(['Anaconda', 'Python_NX'])
  })

  it('leave out stations not imported and markets with no time', () => {
    expect(toStockMessages(withStock, new Set(), () => undefined).markets).toEqual([])
    expect(stock.markets.map((m) => m.message.stationName)).not.toContain("Brom's Pride")
  })
})

describe('Spansh dump lines', () => {
  it('parse one record per line and ignore the array brackets', () => {
    expect(parseLine('[')).toBeNull()
    expect(parseLine(']')).toBeNull()
    expect(parseLine('\t{"id64":1,"name":"A"},')).toEqual({ id64: 1, name: 'A' })
  })
})
