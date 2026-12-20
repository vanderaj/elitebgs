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

// Minimal MongoDB Extended JSON (canonical $oid / $date) for test fixtures.
// Self-contained so it works with any driver version in any package.

function isObjectId(value) {
  return (
    Boolean(value) && typeof value === 'object' && (value._bsontype === 'ObjectID' || value._bsontype === 'ObjectId')
  )
}

/** Convert a document read from MongoDB into JSON-safe Extended JSON. */
function toExtendedJson(value) {
  if (value === null || value === undefined) return value
  if (value instanceof Date) return { $date: value.toISOString() }
  if (isObjectId(value)) return { $oid: value.toHexString() }
  if (Array.isArray(value)) return value.map(toExtendedJson)
  if (typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = toExtendedJson(v)
    return out
  }
  return value
}

/**
 * Convert Extended JSON back into driver types.
 *
 * @param {*} value parsed JSON
 * @param {Function} ObjectId the ObjectId class of the caller's driver
 */
function fromExtendedJson(value, ObjectId) {
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) return value.map((v) => fromExtendedJson(v, ObjectId))
  if (typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 1 && keys[0] === '$oid') return new ObjectId(value.$oid)
    if (keys.length === 1 && keys[0] === '$date') return new Date(value.$date)
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = fromExtendedJson(v, ObjectId)
    return out
  }
  return value
}

module.exports = { toExtendedJson, fromExtendedJson }
