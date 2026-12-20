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

// Make the natural keys unique: a faction's name, a system's address and a station's
// market id. The listener processes EDDN messages concurrently, and without unique
// indexes two messages could each create the same new record. New databases get these
// indexes from the models; this upgrades existing ones.
//
// If a collection already has duplicates, the migration lists them and leaves that
// collection alone: merging two records means repointing history and references, which
// needs a decision per case. Fix them, then run it again. Idempotent.
//
//   node migrations/20261220-unique-keys.js --dry-run   # report only
//   node migrations/20261220-unique-keys.js             # apply
//
// Uses MONGO_URL / MONGO_USER / MONGO_PASSWORD from the backend's config.

const TARGETS = [
  { collection: 'ebgsfactionv5', field: 'name_lower' },
  { collection: 'ebgssystemv5', field: 'system_address' },
  { collection: 'ebgsstationv5', field: 'market_id' },
]

/**
 * @param {import('mongodb').Db} db
 * @param {{ targets?: {collection: string, field: string}[], dryRun?: boolean, log?: (msg: string) => void }} [options]
 * @returns {Promise<Record<string, { duplicates: {value: unknown, count: number}[], action: string }>>}
 */
async function up(db, { targets = TARGETS, dryRun = false, log = console.log } = {}) {
  const report = {}
  for (const { collection, field } of targets) {
    const coll = db.collection(collection)
    const duplicates = await coll
      .aggregate(
        [
          { $match: { [field]: { $exists: true } } },
          { $group: { _id: `$${field}`, count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 100 },
        ],
        { allowDiskUse: true },
      )
      .map((d) => ({ value: d._id, count: d.count }))
      .toArray()
    const name = `${field}_1`
    const existing = (await coll.indexes().catch(() => [])).find((i) => i.name === name)
    let action
    if (duplicates.length) {
      action = 'skipped: duplicates'
    } else if (existing?.unique) {
      action = 'already unique'
    } else if (dryRun) {
      action = existing ? 'would replace index' : 'would create index'
    } else {
      // Same name as the model's index, so Mongoose sees it as its own
      if (existing) await coll.dropIndex(name)
      await coll.createIndex({ [field]: 1 }, { name, unique: true })
      action = existing ? 'replaced index' : 'created index'
    }
    report[collection] = { duplicates, action }
    const listed = duplicates.length ? ` ${JSON.stringify(duplicates.slice(0, 10))}` : ''
    log(`${collection}.${field}: ${action}${listed}`)
  }
  return report
}

module.exports = { up, TARGETS }

if (require.main === module) {
  const { MongoClient } = require('mongodb')
  const config = require('../config')
  const dryRun = process.argv.includes('--dry-run')
  const client = new MongoClient(config.mongo.url, {
    auth: config.mongo.user ? { username: config.mongo.user, password: config.mongo.password } : undefined,
  })
  client
    .connect()
    .then(() => up(client.db(), { dryRun }))
    .then((report) => {
      console.log(JSON.stringify(report, null, 2))
      if (Object.values(report).some((r) => r.duplicates.length)) process.exitCode = 1
    })
    .catch((err) => {
      console.error(err)
      process.exitCode = 1
    })
    .finally(() => client.close())
}
