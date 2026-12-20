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

// Time five API queries on MongoDB (the v6 routes' pipelines, run with the driver) and on the
// prototype's PostgreSQL (the same answers in SQL), check that both return the same data, time
// the listener's write pattern on both, and report disk use.
//
//   node bench.js [--runs 20] [--writes 500] [--no-writes]
//
// Times are database round trips measured in Node, including decoding the result: no HTTP,
// no Redis. The first run of each query is reported separately from the median of the rest.

const { mongoClient, pgPool } = require('./connections')

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? Number(args[i + 1]) : fallback
}
const RUNS = opt('--runs', 20)
const WRITES = opt('--writes', 500)
const DAY = 86400000
const MAX_HISTORY = 10000

// The window the earlier HTTP baseline used: the last 30 days
const timeMax = new Date()
const timeMin = new Date(timeMax.getTime() - 30 * DAY)

// mongoose-aggregate-paginate-v2 with a countQuery: the page ($skip/$limit) and the count
// ($group) run side by side
async function mongoPage(coll, pipeline, countPipeline) {
  const options = { allowDiskUse: true, maxTimeMS: 60000 }
  const [docs, count] = await Promise.all([
    coll.aggregate([...pipeline, { $skip: 0 }, { $limit: 10 }], options).toArray(),
    coll.aggregate([...countPipeline, { $group: { _id: null, count: { $sum: 1 } } }], options).toArray()
  ])
  return { docs, total: count[0]?.count ?? 0 }
}

const mongoQueries = (db) => ({
  // GET /factions?name=the dark wheel
  faction: async () => {
    const match = { $match: { name_lower: 'the dark wheel' } }
    return mongoPage(
      db.collection('ebgsfactionv5'),
      [
        match,
        { $addFields: { system_ids: { $map: { input: '$faction_presence', as: 's', in: '$$s.system_id' } } } },
        {
          $addFields: {
            faction_presence: { $map: { input: '$faction_presence', as: 's', in: { $mergeObjects: ['$$s', {}] } } }
          }
        },
        { $project: { system_ids: 0, system_details: 0 } }
      ],
      [match]
    )
  },
  // GET /factions?name=the dark wheel&timeMin&timeMax
  factionHistory: async () => {
    const match = { $match: { name_lower: 'the dark wheel' } }
    return mongoPage(
      db.collection('ebgsfactionv5'),
      [
        match,
        { $addFields: { system_ids: { $map: { input: '$faction_presence', as: 's', in: '$$s.system_id' } } } },
        {
          $lookup: {
            from: 'ebgshistoryfactionv5',
            as: 'history',
            let: { id: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$faction_id', '$$id'] },
                      { $gte: ['$updated_at', timeMin] },
                      { $lte: ['$updated_at', timeMax] }
                    ]
                  }
                }
              },
              { $project: { systems: 0 } },
              { $project: { faction_id: 0, faction_name: 0, faction_name_lower: 0 } },
              { $limit: MAX_HISTORY + 1 }
            ]
          }
        },
        {
          $addFields: {
            faction_presence: { $map: { input: '$faction_presence', as: 's', in: { $mergeObjects: ['$$s', {}] } } }
          }
        },
        { $project: { system_ids: 0, system_details: 0 } }
      ],
      [match]
    )
  },
  // GET /systems?name=sol&timeMin&timeMax&factionDetails=true
  system: async () => {
    const match = { $match: { name_lower: 'sol' } }
    return mongoPage(
      db.collection('ebgssystemv5'),
      [
        match,
        {
          $lookup: {
            from: 'ebgshistorysystemv5',
            as: 'history',
            let: { id: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$system_id', '$$id'] },
                      { $gte: ['$updated_at', timeMin] },
                      { $lte: ['$updated_at', timeMax] }
                    ]
                  }
                }
              },
              { $project: { system_id: 0, system_name: 0, system_name_lower: 0 } },
              { $limit: MAX_HISTORY + 1 }
            ]
          }
        },
        {
          $lookup: {
            from: 'ebgsfactionv5',
            as: 'faction_details',
            let: { faction_ids: { $map: { input: '$factions', in: '$$this.faction_id' } } },
            pipeline: [{ $match: { $expr: { $in: ['$_id', '$$faction_ids'] } } }]
          }
        },
        {
          $addFields: {
            faction_details: {
              $map: {
                input: '$faction_details',
                as: 'f',
                in: {
                  $mergeObjects: [
                    '$$f',
                    {
                      faction_presence: {
                        $ifNull: [
                          {
                            $arrayElemAt: [
                              {
                                $filter: {
                                  input: '$$f.faction_presence',
                                  as: 'p',
                                  cond: { $eq: ['$$p.system_id', '$_id'] }
                                }
                              },
                              0
                            ]
                          },
                          null
                        ]
                      }
                    }
                  ]
                }
              }
            }
          }
        },
        {
          $addFields: {
            factions: {
              $map: {
                input: '$factions',
                as: 'fl',
                in: {
                  $mergeObjects: [
                    '$$fl',
                    {
                      faction_details: {
                        $arrayElemAt: [
                          {
                            $filter: {
                              input: '$faction_details',
                              as: 'f',
                              cond: { $eq: ['$$f._id', '$$fl.faction_id'] }
                            }
                          },
                          0
                        ]
                      }
                    }
                  ]
                }
              }
            }
          }
        },
        { $project: { faction_details: 0 } }
      ],
      [match]
    )
  },
  // GET /stations?system=sol
  stations: async () => {
    const match = { $match: { system_lower: 'sol' } }
    return mongoPage(db.collection('ebgsstationv5'), [match], [match])
  },
  // GET /ticks?timeMin&timeMax
  ticks: async () =>
    db
      .collection('ticktimesv4')
      .find({ time: { $gte: timeMin, $lte: timeMax } }, { projection: { __v: 0 } })
      .sort({ time: -1 })
      .toArray()
})

// The same answers in SQL. Each returns the record's columns plus its nested lists as json
// columns, which node-postgres decodes into the document the API returns. The lists are built
// as json, not jsonb (the alias is e: systems has a column named x): converting a 4,000-entry list to jsonb and back made the Dark Wheel query
// four times slower (90 ms against 21 ms).
const PRESENCE_COLS = `system_id, system_name, system_name_lower, state, influence, happiness,
  active_states, pending_states, recovering_states, conflicts, updated_at`
const PRESENCE = `(SELECT coalesce(json_agg(e), '[]') FROM (
    SELECT ${PRESENCE_COLS} FROM faction_presence p WHERE p.faction_id = f.id) e) AS faction_presence`
const FACTION_HISTORY = `(SELECT coalesce(json_agg(e), '[]') FROM (
    SELECT id, system_id, system_name, system_name_lower, updated_at, updated_by, state, influence,
      happiness, active_states, pending_states, recovering_states, conflicts, "left"
    FROM faction_history h WHERE h.faction_id = f.id AND h.updated_at BETWEEN $2 AND $3
    LIMIT ${MAX_HISTORY + 1}) e) AS history`
const SYSTEM_HISTORY = `(SELECT coalesce(json_agg(e), '[]') FROM (
    SELECT id, updated_at, updated_by, population, government, allegiance, state, security,
      controlling_minor_faction_cased, controlling_minor_faction, controlling_minor_faction_id, factions, conflicts
    FROM system_history h WHERE h.system_id = s.id AND h.updated_at BETWEEN $2 AND $3
    LIMIT ${MAX_HISTORY + 1}) e) AS history`
// The system's faction list, each entry with the faction's record and its presence here
const SYSTEM_FACTIONS = `(SELECT coalesce(json_agg(json_build_object(
      'faction_id', sf.value->'faction_id', 'name', sf.value->'name', 'name_lower', sf.value->'name_lower',
      'faction_details', CASE WHEN f.id IS NULL THEN NULL ELSE json_build_object(
        'id', f.id, 'name', f.name, 'name_lower', f.name_lower, 'updated_at', f.updated_at,
        'government', f.government, 'allegiance', f.allegiance, 'home_system_name', f.home_system_name,
        'is_player_faction', f.is_player_faction,
        'faction_presence', CASE WHEN p.faction_id IS NULL THEN NULL ELSE json_build_object(
          'system_id', p.system_id, 'system_name', p.system_name, 'system_name_lower', p.system_name_lower,
          'state', p.state, 'influence', p.influence, 'happiness', p.happiness,
          'active_states', p.active_states, 'pending_states', p.pending_states,
          'recovering_states', p.recovering_states, 'conflicts', p.conflicts, 'updated_at', p.updated_at) END) END)
      ORDER BY sf.ordinality), '[]')
    FROM jsonb_array_elements(s.factions) WITH ORDINALITY sf
    LEFT JOIN factions f ON f.id = (sf.value->>'faction_id')::bigint
    LEFT JOIN faction_presence p ON p.faction_id = f.id AND p.system_id = s.id) AS factions`

// The page and its count side by side, as the paginate plugin does
async function pgPage(pg, pageSql, countSql, params) {
  const [docs, count] = await Promise.all([pg.query(pageSql, params), pg.query(countSql, [params[0]])])
  return { docs: docs.rows, total: count.rows[0].n }
}

const pgQueries = (pg) => ({
  faction: async () =>
    pgPage(
      pg,
      `SELECT f.*, ${PRESENCE} FROM factions f WHERE f.name_lower = $1 ORDER BY f.id LIMIT 10`,
      'SELECT count(*)::int AS n FROM factions WHERE name_lower = $1',
      ['the dark wheel']
    ),
  factionHistory: async () =>
    pgPage(
      pg,
      `SELECT f.*, ${PRESENCE}, ${FACTION_HISTORY} FROM factions f WHERE f.name_lower = $1 ORDER BY f.id LIMIT 10`,
      'SELECT count(*)::int AS n FROM factions WHERE name_lower = $1',
      ['the dark wheel', timeMin, timeMax]
    ),
  system: async () =>
    pgPage(
      pg,
      `SELECT s.id, s.name, s.name_lower, s.name_aliases, s.x, s.y, s.z, s.system_address, s.population,
         s.government, s.allegiance, s.state, s.security, s.primary_economy, s.secondary_economy,
         s.needs_permit, s.reserve_type, s.controlling_minor_faction_cased, s.controlling_minor_faction,
         s.controlling_minor_faction_id, s.conflicts, s.updated_at, ${SYSTEM_HISTORY}, ${SYSTEM_FACTIONS}
       FROM systems s WHERE s.name_lower = $1 ORDER BY s.id LIMIT 10`,
      'SELECT count(*)::int AS n FROM systems WHERE name_lower = $1',
      ['sol', timeMin, timeMax]
    ),
  stations: async () =>
    pgPage(
      pg,
      'SELECT * FROM stations s WHERE s.system_lower = $1 ORDER BY s.id LIMIT 10',
      'SELECT count(*)::int AS n FROM stations WHERE system_lower = $1',
      ['sol']
    ),
  ticks: async () =>
    (
      await pg.query('SELECT time, updated_at FROM ticks WHERE time BETWEEN $1 AND $2 ORDER BY time DESC', [
        timeMin,
        timeMax
      ])
    ).rows
})

// What each answer must agree on between the two databases
const summarise = {
  faction: (r) => ({ total: r.total, presences: r.docs[0]?.faction_presence.length }),
  factionHistory: (r) => ({
    total: r.total,
    presences: r.docs[0]?.faction_presence.length,
    history: r.docs[0]?.history.length
  }),
  system: (r) => {
    const s = r.docs[0]
    return {
      total: r.total,
      history: s?.history.length,
      factions: s?.factions.length,
      withDetails: s?.factions.filter((f) => f.faction_details).length,
      withPresence: s?.factions.filter((f) => f.faction_details?.faction_presence).length,
      influences: s?.factions.map((f) => f.faction_details?.faction_presence?.influence ?? null).join(',')
    }
  },
  stations: (r) => ({ total: r.total, page: r.docs.length }),
  ticks: (r) => ({
    ticks: r.length,
    newest: r[0] && new Date(r[0].time).toISOString(),
    oldest: r.at(-1) && new Date(r.at(-1).time).toISOString()
  })
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}
const p95 = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]
}

async function time(fn) {
  const start = process.hrtime.bigint()
  const result = await fn()
  return { ms: Number(process.hrtime.bigint() - start) / 1e6, result }
}

async function readBench(mongoDb, pg) {
  const mq = mongoQueries(mongoDb)
  const pq = pgQueries(pg)
  const rows = []
  for (const name of Object.keys(mq)) {
    const out = { query: name }
    for (const [label, q] of [
      ['mongo', mq[name]],
      ['pg', pq[name]]
    ]) {
      const first = await time(q)
      const rest = []
      for (let i = 0; i < RUNS; i++) rest.push((await time(q)).ms)
      out[label] = { first: first.ms, median: median(rest), p95: p95(rest), summary: summarise[name](first.result) }
    }
    out.match = JSON.stringify(out.mongo.summary) === JSON.stringify(out.pg.summary)
    rows.push(out)
  }
  return rows
}

// The listener's pattern: one transaction per system message, upserting the system, the
// presence of each of its factions, and writing system and faction history. Runs on scratch
// collections/tables, from a pool of 50 factions so presence lists grow as they do in use.
async function writeBench(mongo, pg) {
  const FACTIONS = 50
  const PER_SYSTEM = 5
  const factionNames = Array.from({ length: FACTIONS }, (_, i) => `pgproto faction ${i}`)
  const pickFactions = (n) => Array.from({ length: PER_SYSTEM }, (_, j) => factionNames[(n * 7 + j * 11) % FACTIONS])
  const states = [{ state: 'boom' }, { state: 'expansion' }]
  const results = {}

  // MongoDB: pgproto_* scratch collections, dropped afterwards. The app user may only write to
  // the app's own databases; elite_bgs_fixtures is used only when tools/fixtures rebuilds the
  // test fixtures, so nothing else reads it meanwhile.
  const sdb = mongo.db(process.env.PGPROTO_MONGO_SCRATCH_DB || 'elite_bgs_fixtures')
  const names = ['pgproto_systems', 'pgproto_factions', 'pgproto_history_faction', 'pgproto_history_system']
  const drop = async () => {
    for (const n of names) await sdb.collection(n).drop().catch(() => {})
  }
  await drop()
  try {
    const systems = sdb.collection('pgproto_systems')
    const factions = sdb.collection('pgproto_factions')
    const hf = sdb.collection('pgproto_history_faction')
    const hs = sdb.collection('pgproto_history_system')
    await systems.createIndex({ system_address: 1 }, { unique: true })
    await systems.createIndex({ name_lower: 1 })
    await factions.createIndex({ name_lower: 1 }, { unique: true })
    await factions.createIndex({ 'faction_presence.system_id': 1 })
    await hf.createIndex({ faction_id: 1, updated_at: 1 })
    await hf.createIndex({ system_id: 1, updated_at: 1 })
    await hs.createIndex({ system_id: 1, updated_at: 1 })
    await factions.insertMany(factionNames.map((name) => ({ name, name_lower: name, faction_presence: [] })))

    const writeOne = async (n) => {
      const session = mongo.startSession()
      try {
        await session.withTransaction(async () => {
          const now = new Date()
          const sys = await systems.findOneAndUpdate(
            { system_address: String(9000000 + n) },
            {
              $set: {
                name: `PgProto ${n}`,
                name_lower: `pgproto ${n}`,
                population: n,
                state: 'boom',
                factions: pickFactions(n).map((name) => ({ name, name_lower: name })),
                updated_at: now
              }
            },
            { upsert: true, returnDocument: 'after', session }
          )
          await hs.insertOne({ system_id: sys._id, updated_at: now, population: n, state: 'boom' }, { session })
          for (const name of pickFactions(n)) {
            const presence = {
              system_name: `PgProto ${n}`,
              system_name_lower: `pgproto ${n}`,
              system_id: sys._id,
              state: 'boom',
              influence: 0.2,
              active_states: states,
              pending_states: [],
              recovering_states: [],
              conflicts: [],
              updated_at: now
            }
            // setFactionPresence: replace this system's entry, or add it
            const set = await factions.findOneAndUpdate(
              { name_lower: name, 'faction_presence.system_id': sys._id },
              { $set: { 'faction_presence.$': presence } },
              { session, projection: { _id: 1 } }
            )
            const f =
              set ??
              (await factions.findOneAndUpdate(
                { name_lower: name },
                { $push: { faction_presence: presence } },
                { session, projection: { _id: 1 } }
              ))
            await hf.insertOne(
              { faction_id: f._id, system_id: sys._id, updated_at: now, influence: 0.2, active_states: states },
              { session }
            )
          }
        })
      } finally {
        await session.endSession()
      }
    }
    results.mongo = await runWrites(writeOne)
  } finally {
    await drop()
  }

  // PostgreSQL: scratch tables shaped like the real ones
  await pg.query('DROP SCHEMA IF EXISTS pgproto_scratch CASCADE; CREATE SCHEMA pgproto_scratch')
  try {
    for (const t of ['systems', 'factions', 'faction_presence', 'faction_history', 'system_history']) {
      await pg.query(`CREATE TABLE pgproto_scratch.${t} (LIKE public.${t} INCLUDING ALL)`)
    }
    // LIKE copies the identity columns' definitions but shares no sequence: give them their own
    for (const t of ['systems', 'factions', 'faction_history', 'system_history']) {
      await pg.query(`ALTER TABLE pgproto_scratch.${t} ALTER COLUMN id DROP IDENTITY IF EXISTS`)
      await pg.query(`ALTER TABLE pgproto_scratch.${t} ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY`)
    }
    await pg.query(
      `INSERT INTO pgproto_scratch.factions (name, name_lower) SELECT n, n FROM unnest($1::text[]) n`,
      [factionNames]
    )
    const writeOne = async (n) => {
      const client = await pg.connect()
      try {
        await client.query('BEGIN')
        const now = new Date()
        const names = pickFactions(n)
        const sys = await client.query(
          `INSERT INTO pgproto_scratch.systems (name, name_lower, system_address, population, state, factions, updated_at)
           VALUES ($1, $2, $3, $4, 'boom', $5, $6)
           ON CONFLICT (system_address) DO UPDATE SET name = EXCLUDED.name, population = EXCLUDED.population,
             state = EXCLUDED.state, factions = EXCLUDED.factions, updated_at = EXCLUDED.updated_at
           RETURNING id`,
          [
            `PgProto ${n}`,
            `pgproto ${n}`,
            9000000 + n,
            n,
            JSON.stringify(names.map((name) => ({ name, name_lower: name }))),
            now
          ]
        )
        const systemId = sys.rows[0].id
        await client.query(
          `INSERT INTO pgproto_scratch.system_history (system_id, updated_at, population, state)
           VALUES ($1, $2, $3, 'boom')`,
          [systemId, now, n]
        )
        const fs = await client.query('SELECT id FROM pgproto_scratch.factions WHERE name_lower = ANY($1)', [names])
        const factionIds = fs.rows.map((r) => r.id)
        await client.query(
          `INSERT INTO pgproto_scratch.faction_presence (faction_id, system_id, system_name, system_name_lower,
             state, influence, active_states, pending_states, recovering_states, conflicts, updated_at)
           SELECT f, $2, $3, $4, 'boom', 0.2, $5, '[]', '[]', '[]', $6 FROM unnest($1::bigint[]) f
           ON CONFLICT (faction_id, system_id) DO UPDATE SET state = EXCLUDED.state, influence = EXCLUDED.influence,
             active_states = EXCLUDED.active_states, updated_at = EXCLUDED.updated_at`,
          [factionIds, systemId, `PgProto ${n}`, `pgproto ${n}`, JSON.stringify(states), now]
        )
        await client.query(
          `INSERT INTO pgproto_scratch.faction_history (faction_id, system_id, updated_at, influence, active_states)
           SELECT f, $2, $3, 0.2, $4 FROM unnest($1::bigint[]) f`,
          [factionIds, systemId, now, JSON.stringify(states)]
        )
        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      } finally {
        client.release()
      }
    }
    results.pg = await runWrites(writeOne)
  } finally {
    await pg.query('DROP SCHEMA IF EXISTS pgproto_scratch CASCADE')
  }
  return results
}

// WRITES new systems one at a time, then the same systems again 8 at a time (updates)
async function runWrites(writeOne) {
  const t1 = Date.now()
  for (let n = 0; n < WRITES; n++) await writeOne(n)
  const sequential = WRITES / ((Date.now() - t1) / 1000)
  const t2 = Date.now()
  let next = 0
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (next < WRITES) await writeOne(next++)
    })
  )
  const concurrent = WRITES / ((Date.now() - t2) / 1000)
  return { sequential: Math.round(sequential), concurrent8: Math.round(concurrent) }
}

async function disk(mongoDb, pg) {
  const collections = {
    ebgsfactionv5: ['factions', 'faction_presence'],
    ebgssystemv5: ['systems'],
    ebgsstationv5: ['stations'],
    ebgshistoryfactionv5: ['faction_history'],
    ebgshistorysystemv5: ['system_history'],
    ebgshistorystationv5: ['station_history'],
    ticktimesv4: ['ticks']
  }
  const MB = 1048576
  const out = []
  for (const [coll, tables] of Object.entries(collections)) {
    const [s] = await mongoDb
      .collection(coll)
      .aggregate([{ $collStats: { storageStats: {} } }])
      .toArray()
    const r = await pg.query(
      `SELECT sum(pg_table_size(t::regclass))::bigint AS data, sum(pg_indexes_size(t::regclass))::bigint AS idx
       FROM unnest($1::text[]) t`,
      [tables]
    )
    out.push({
      collection: coll,
      tables: tables.join(' + '),
      mongoDataMB: +(s.storageStats.storageSize / MB).toFixed(1),
      mongoIndexMB: +(s.storageStats.totalIndexSize / MB).toFixed(1),
      pgDataMB: +(r.rows[0].data / MB).toFixed(1),
      pgIndexMB: +(r.rows[0].idx / MB).toFixed(1)
    })
  }
  const db = await pg.query('SELECT pg_database_size(current_database()) AS b')
  return { tables: out, pgDatabaseMB: +(db.rows[0].b / MB).toFixed(1) }
}

async function main() {
  const mongo = mongoClient()
  const pg = pgPool()
  try {
    await mongo.connect()
    const mongoDb = mongo.db()
    const report = { runs: RUNS, window: [timeMin.toISOString(), timeMax.toISOString()] }
    report.reads = await readBench(mongoDb, pg)
    if (!args.includes('--no-writes')) report.writes = await writeBench(mongo, pg)
    report.disk = await disk(mongoDb, pg)
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await mongo.close()
    await pg.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
