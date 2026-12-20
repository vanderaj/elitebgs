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

// Reading the public API's query strings into the plain filters the data modules take.
// The OpenAPI validator has already checked each parameter's type and format.

const _ = require('lodash')

const WEEK = 604800000

/** A parameter given once or repeated, as a list; undefined when absent or empty. */
function optionalList(value, transform = (v) => v) {
  if (!value) return undefined
  return (Array.isArray(value) ? value : [value]).map((v) => transform(v))
}

/** The same, lowercased (names, symbols and states are stored lowercase). */
function lowerList(value) {
  return optionalList(value, _.toLower)
}

/**
 * The prefix of a beginsWith search, lowercased; undefined when there is none. An empty
 * prefix counts when a page is asked for (listing everything, a page at a time).
 */
function beginsWith(query) {
  if (query.beginsWith || (query.beginsWith === '' && query.page)) return query.beginsWith.toLowerCase()
  return undefined
}

/**
 * The history the request asks for: the latest `count` entries, a time window (a week
 * either side of a lone timeMin or timeMax), or null for none.
 */
function historyWindow(query) {
  if (query.count) return { count: +query.count }
  if (query.timeMin && query.timeMax) {
    return { from: new Date(Number(query.timeMin)), to: new Date(Number(query.timeMax)) }
  }
  if (query.timeMin) {
    return { from: new Date(Number(query.timeMin)), to: new Date(Number(+query.timeMin + WEEK)) }
  }
  if (query.timeMax) {
    return { from: new Date(Number(+query.timeMax - WEEK)), to: new Date(Number(query.timeMax)) }
  }
  return null
}

/** Whether any filter in the object is set: a list query must have at least one. */
function hasFilter(filter) {
  return Object.values(filter).some((value) => value !== undefined)
}

module.exports = { optionalList, lowerList, beginsWith, historyWindow, hasFilter }
