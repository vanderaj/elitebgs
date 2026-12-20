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

// Make the natural keys unique: a faction's name, a system's address and a station's
// market id. The listener processes EDDN messages concurrently, and without unique
// indexes two messages could each create the same new record. New databases get these
// indexes from the models; this upgrades existing ones.
//
// If a collection already has duplicates, the migration lists them and leaves that
// collection alone: merging two records means repointing history and references, which
// needs a decision per case. Fix them, then run it again. Idempotent.
//
//   node migrations/20261220-unique-keys.ts --dry-run   # report only
//   node migrations/20261220-unique-keys.ts             # apply
//
// Uses MONGO_URL / MONGO_USER / MONGO_PASSWORD from the backend's config.

import type { Db } from 'mongodb'

import { type Log, runFromCommandLine } from './cli.ts'

export const TARGETS = [
  { collection: 'ebgsfactionv5', field: 'name_lower' },
  { collection: 'ebgssystemv5', field: 'system_address' },
  { collection: 'ebgsstationv5', field: 'market_id' },
]

interface Report {
  duplicates: { value: unknown; count: number }[]
  action: string
}

export async function up(
  db: Db,
  {
    targets = TARGETS,
    dryRun = false,
    log = console.log,
  }: { targets?: { collection: string; field: string }[]; dryRun?: boolean; log?: Log } = {},
): Promise<Record<string, Report>> {
  const report: Record<string, Report> = {}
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
      .map((d) => ({ value: d._id as unknown, count: d.count as number }))
      .toArray()
    const name = `${field}_1`
    const existing = (await coll.indexes().catch(() => [])).find((i) => i.name === name)
    let action: string
    if (duplicates.length) {
      action = 'skipped: duplicates'
    } else if (existing?.unique) {
      action = 'already unique'
    } else if (dryRun) {
      action = existing ? 'would replace index' : 'would create index'
    } else {
      // Same name as the model's index, so Mongoose sees it as its own
      if (existing) await coll.dropIndex(name)
      await coll.createIndex({ [field]: 1 }, { name, unique: true }, {})
      action = existing ? 'replaced index' : 'created index'
    }
    report[collection] = { duplicates, action }
    const listed = duplicates.length ? ` ${JSON.stringify(duplicates.slice(0, 10))}` : ''
    log(`${collection}.${field}: ${action}${listed}`)
  }
  return report
}

if (import.meta.main) {
  void runFromCommandLine(up, (report) => Object.values(report).some((r) => r.duplicates.length > 0))
}
