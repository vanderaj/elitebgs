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

// Helpers shared by the data modules. MongoDB-specific: the routes never see these.

const mongoose = require('mongoose')

const { MAX_HISTORY } = require('../modules/utilities/history_limit')

// ObjectId is a class from Mongoose 7 (bson 5) on; it can't be called as a converter
const toObjectId = (id) => new mongoose.Types.ObjectId(id)

/** A filter value: one value matches by equality, several with $in. */
function oneOrMany(values) {
  return values.length === 1 ? values[0] : { $in: values }
}

/** The same, as an $elemMatch condition on an array of plain values. */
function oneOrManyElement(values) {
  return values.length === 1 ? { $eq: values[0] } : { $in: values }
}

// A request that takes longer than this is stopped
const aggregateOptions = { maxTimeMS: 60000 }

const RECORDS_PER_PAGE = 10

/** Run an aggregate through mongoose-aggregate-paginate-v2, with the API's page labels. */
function paginate(model, aggregate, countAggregate, page) {
  aggregate.allowDiskUse(true)
  return model.aggregatePaginate(aggregate, {
    page,
    countQuery: countAggregate,
    limit: RECORDS_PER_PAGE,
    customLabels: {
      totalDocs: 'total',
      totalPages: 'pages',
    },
  })
}

// Faction history entries once carried every system the faction was in (`systems`), which
// made a large faction's entries megabytes each. The listener no longer writes the list and
// the migration 20261221-faction-history-left removes it; until a database is migrated, drop
// it as early as possible in the lookup, before any $group copies it.
const dropSystemLists = { $project: { systems: 0 } }

// Stop a history lookup one entry past the API's limit: enough to know it was exceeded
const capHistory = { $limit: MAX_HISTORY + 1 }

module.exports = { toObjectId, oneOrMany, oneOrManyElement, aggregateOptions, paginate, dropSystemLists, capHistory }
