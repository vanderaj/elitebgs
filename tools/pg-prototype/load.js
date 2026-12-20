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

'use strict'

// Copy the MongoDB elite_bgs database into the prototype's PostgreSQL (schema.sql). Reads
// MongoDB only. Rows go in as batches of JSON through jsonb_populate_recordset, one statement
// per batch. Prints row counts, skipped records and timings.
//
//   node load.js

const fs = require('fs')
const path = require('path')
const { mongoClient, pgPool } = require('./connections')

const BATCH = 5000

const ids = { faction: new Map(), system: new Map(), station: new Map() }
const report = {}
const skipped = {}
const skip = (what) => (skipped[what] = (skipped[what] || 0) + 1)

const hex = (oid) => (oid ? oid.toHexString() : null)
const ref = (map, oid) => (oid ? (map.get(oid.toHexString()) ?? null) : null)
const numeric = (v) => (v != null && /^\d+$/.test(String(v)) ? String(v) : null)
const list = (v) => (Array.isArray(v) ? v : [])

// ObjectIds inside nested lists become the prototype's ids (or null when the record is gone)
const mapConflictFaction = (f) =>
  f && {
    ...f,
    faction_id: ref(ids.faction, f.faction_id),
    station_id: ref(ids.station, f.station_id)
  }
const mapSystemConflicts = (cs) =>
  list(cs).map((c) => ({ ...c, faction1: mapConflictFaction(c.faction1), faction2: mapConflictFaction(c.faction2) }))
const mapFactionConflicts = (cs) =>
  list(cs).map((c) => ({
    ...c,
    opponent_faction_id: ref(ids.faction, c.opponent_faction_id),
    station_id: ref(ids.station, c.station_id)
  }))
const mapFactionRefs = (fs) => list(fs).map((f) => ({ ...f, faction_id: ref(ids.faction, f.faction_id) }))

async function insertRows(pg, table, rows) {
  if (rows.length === 0) return
  await pg.query(`INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`, [
    JSON.stringify(rows)
  ])
}

// Stream a collection, turn each document into rows for one or more tables, insert in batches
async function copy(db, pg, collection, toRows) {
  const started = Date.now()
  const buffers = {}
  let docs = 0
  const flush = async (force) => {
    for (const [table, rows] of Object.entries(buffers)) {
      if (rows.length >= BATCH || (force && rows.length)) {
        await insertRows(pg, table, rows.splice(0))
      }
    }
  }
  for await (const doc of db.collection(collection).find({}, { batchSize: BATCH })) {
    docs++
    for (const [table, row] of toRows(doc)) {
      ;(buffers[table] ||= []).push(row)
      report[table] = (report[table] || 0) + 1
    }
    await flush(false)
  }
  await flush(true)
  console.log(`${collection}: ${docs} documents in ${((Date.now() - started) / 1000).toFixed(1)} s`)
}

// First pass: give every faction, system and station its id, so references can be mapped
async function assignIds(db) {
  for (const [kind, collection] of [
    ['faction', 'ebgsfactionv5'],
    ['system', 'ebgssystemv5'],
    ['station', 'ebgsstationv5']
  ]) {
    let next = 1
    for await (const doc of db.collection(collection).find({}, { projection: { _id: 1 }, batchSize: 20000 })) {
      ids[kind].set(hex(doc._id), next++)
    }
  }
}

let historyId = { faction_history: 0, system_history: 0, station_history: 0 }

async function main() {
  const mongo = mongoClient()
  const pg = pgPool()
  const started = Date.now()
  try {
    await mongo.connect()
    const db = mongo.db()
    await pg.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'))
    await assignIds(db)

    await copy(db, pg, 'ebgsfactionv5', function* (f) {
      const id = ids.faction.get(hex(f._id))
      yield [
        'factions',
        {
          id,
          name: f.name,
          name_lower: f.name_lower,
          updated_at: f.updated_at,
          government: f.government,
          allegiance: f.allegiance,
          home_system_name: f.home_system_name,
          is_player_faction: f.is_player_faction
        }
      ]
      const seen = new Set()
      for (const p of list(f.faction_presence)) {
        const systemId = ref(ids.system, p.system_id)
        if (systemId == null) {
          skip('faction_presence: system not found')
          continue
        }
        if (seen.has(systemId)) {
          skip('faction_presence: system listed twice')
          continue
        }
        seen.add(systemId)
        yield [
          'faction_presence',
          {
            faction_id: id,
            system_id: systemId,
            system_name: p.system_name,
            system_name_lower: p.system_name_lower,
            state: p.state,
            influence: p.influence,
            happiness: p.happiness,
            active_states: list(p.active_states),
            pending_states: list(p.pending_states),
            recovering_states: list(p.recovering_states),
            conflicts: mapFactionConflicts(p.conflicts),
            updated_at: p.updated_at
          }
        ]
      }
    })

    await copy(db, pg, 'ebgssystemv5', function* (s) {
      const address = numeric(s.system_address)
      if (address == null) {
        skip('systems: non-numeric system_address')
        return
      }
      yield [
        'systems',
        {
          id: ids.system.get(hex(s._id)),
          name: s.name,
          name_lower: s.name_lower,
          name_aliases: list(s.name_aliases),
          x: s.x,
          y: s.y,
          z: s.z,
          system_address: address,
          population: s.population,
          government: s.government,
          allegiance: s.allegiance,
          state: s.state,
          security: s.security,
          primary_economy: s.primary_economy,
          secondary_economy: s.secondary_economy,
          needs_permit: s.needs_permit,
          reserve_type: s.reserve_type,
          controlling_minor_faction_cased: s.controlling_minor_faction_cased,
          controlling_minor_faction: s.controlling_minor_faction,
          controlling_minor_faction_id: ref(ids.faction, s.controlling_minor_faction_id),
          factions: mapFactionRefs(s.factions),
          conflicts: mapSystemConflicts(s.conflicts),
          updated_at: s.updated_at
        }
      ]
    })

    await copy(db, pg, 'ebgsstationv5', function* (s) {
      const market = numeric(s.market_id)
      if (market == null) {
        skip('stations: non-numeric market_id')
        return
      }
      yield [
        'stations',
        {
          id: ids.station.get(hex(s._id)),
          name: s.name,
          name_lower: s.name_lower,
          name_aliases: list(s.name_aliases),
          market_id: market,
          type: s.type,
          system: s.system,
          system_lower: s.system_lower,
          system_id: ref(ids.system, s.system_id),
          updated_at: s.updated_at,
          government: s.government,
          economy: s.economy,
          all_economies: list(s.all_economies),
          allegiance: s.allegiance,
          state: s.state,
          distance_from_star: s.distance_from_star,
          controlling_minor_faction_cased: s.controlling_minor_faction_cased,
          controlling_minor_faction: s.controlling_minor_faction,
          controlling_minor_faction_id: ref(ids.faction, s.controlling_minor_faction_id),
          services: list(s.services)
        }
      ]
    })

    await copy(db, pg, 'ebgshistoryfactionv5', function* (h) {
      const factionId = ref(ids.faction, h.faction_id)
      if (factionId == null) {
        skip('faction_history: faction not found')
        return
      }
      yield [
        'faction_history',
        {
          id: ++historyId.faction_history,
          faction_id: factionId,
          system_id: ref(ids.system, h.system_id),
          system_name: h.system,
          system_name_lower: h.system_lower,
          updated_at: h.updated_at,
          updated_by: h.updated_by,
          state: h.state,
          influence: h.influence,
          happiness: h.happiness,
          active_states: list(h.active_states),
          pending_states: list(h.pending_states),
          recovering_states: list(h.recovering_states),
          conflicts: mapFactionConflicts(h.conflicts),
          left: h.left
        }
      ]
    })

    await copy(db, pg, 'ebgshistorysystemv5', function* (h) {
      const systemId = ref(ids.system, h.system_id)
      if (systemId == null) {
        skip('system_history: system not found')
        return
      }
      yield [
        'system_history',
        {
          id: ++historyId.system_history,
          system_id: systemId,
          updated_at: h.updated_at,
          updated_by: h.updated_by,
          population: h.population,
          government: h.government,
          allegiance: h.allegiance,
          state: h.state,
          security: h.security,
          controlling_minor_faction_cased: h.controlling_minor_faction_cased,
          controlling_minor_faction: h.controlling_minor_faction,
          controlling_minor_faction_id: ref(ids.faction, h.controlling_minor_faction_id),
          factions: mapFactionRefs(h.factions),
          conflicts: mapSystemConflicts(h.conflicts)
        }
      ]
    })

    await copy(db, pg, 'ebgshistorystationv5', function* (h) {
      const stationId = ref(ids.station, h.station_id)
      if (stationId == null) {
        skip('station_history: station not found')
        return
      }
      yield [
        'station_history',
        {
          id: ++historyId.station_history,
          station_id: stationId,
          updated_at: h.updated_at,
          updated_by: h.updated_by,
          type: h.type,
          government: h.government,
          allegiance: h.allegiance,
          state: h.state,
          controlling_minor_faction_cased: h.controlling_minor_faction_cased,
          controlling_minor_faction: h.controlling_minor_faction,
          controlling_minor_faction_id: ref(ids.faction, h.controlling_minor_faction_id),
          services: list(h.services)
        }
      ]
    })

    await copy(db, pg, 'ticktimesv4', function* (t) {
      yield ['ticks', { time: t.time, updated_at: t.updated_at }]
    })

    // Identity columns continue after the loaded ids
    for (const table of [
      'factions',
      'systems',
      'stations',
      'faction_history',
      'system_history',
      'station_history'
    ]) {
      await pg.query(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT max(id) FROM ${table}), 1))`
      )
    }
    const vacuumStarted = Date.now()
    await pg.query('VACUUM (ANALYZE)')
    console.log(`VACUUM ANALYZE: ${((Date.now() - vacuumStarted) / 1000).toFixed(1)} s`)

    console.log(`\nLoaded in ${((Date.now() - started) / 1000).toFixed(1)} s`)
    console.log('Rows:', JSON.stringify(report, null, 2))
    console.log('Skipped:', JSON.stringify(skipped, null, 2))
  } finally {
    await mongo.close()
    await pg.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
