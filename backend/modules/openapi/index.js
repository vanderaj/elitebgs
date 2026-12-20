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

// The OpenAPI 3.1 spec (openapi/, bundled to openapi/dist/openapi.json) is the source
// of truth for the public API. This module serves it and validates query parameters
// against it, so the docs and the checks cannot drift apart.

const path = require('node:path')
const Ajv2020 = require('ajv/dist/2020')
const addFormats = require('ajv-formats')
const { HttpError } = require('../utilities/http_error')

const SPEC_ID = 'openapi'
const spec = require(path.join(__dirname, '..', '..', '..', 'openapi', 'dist', 'openapi.json'))

// Semantic Versioning: the full version is info.version, and only its major is in the paths
const version = spec.info.version
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`OpenAPI info.version ${version} is not MAJOR.MINOR.PATCH`)
const major = Number(version.split('.')[0])
for (const p of Object.keys(spec.paths)) {
  const m = /^\/ebgs\/v(\d+)\//.exec(p)
  if (m && Number(m[1]) !== major)
    throw new Error(`OpenAPI path ${p} is not under /ebgs/v${major} (info.version ${version})`)
}

/** Ajv that knows the whole spec, so `openapi#/components/...` references resolve. */
function makeAjv(options) {
  // strict: false because OpenAPI adds keywords (examples on parameters, contentMediaType, ...)
  const ajv = new Ajv2020({ strict: false, allErrors: false, validateSchema: false, ...options })
  addFormats(ajv)
  ajv.addSchema(spec, SPEC_ID)
  return ajv
}

const escapePointer = (s) => s.replace(/~/g, '~0').replace(/\//g, '~1')
// Ajv reads `$ref` as a URI, so characters such as { } in path names must be percent-encoded.
const toRef = (pointer) =>
  SPEC_ID +
  pointer
    .split('/')
    .map((s, i) => (i ? encodeURIComponent(s) : s))
    .join('/')

/** Find an operation by operationId: its spec path, method and JSON pointer. */
function findOperation(operationId) {
  for (const [p, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (op && op.operationId === operationId) {
        return { path: p, method, op, pointer: `#/paths/${escapePointer(p)}/${method}` }
      }
    }
  }
  throw new Error(`No operation ${operationId} in the OpenAPI spec`)
}

/** Resolve a local `#/...` pointer in the spec; returns the value and its pointer. */
function deref(node, pointer) {
  if (!node.$ref) return { node, pointer }
  const ref = node.$ref
  const value = ref
    .slice(2)
    .split('/')
    .reduce((obj, key) => obj[key.replace(/~1/g, '/').replace(/~0/g, '~')], spec)
  return { node: value, pointer: ref }
}

/** A JSON schema for an operation's query string, built from its parameter list. */
function querySchema(operationId) {
  const { op, pointer } = findOperation(operationId)
  const properties = {}
  const required = []
  ;(op.parameters || []).forEach((raw, i) => {
    const { node: param, pointer: paramPointer } = deref(raw, `${pointer}/parameters/${i}`)
    if (param.in !== 'query') return
    properties[param.name] = { $ref: toRef(`${paramPointer}/schema`) }
    if (param.required) required.push(param.name)
  })
  // Unknown parameters are ignored, as the spec says, so older clients keep working.
  return { type: 'object', properties, required }
}

// Query values arrive as strings (or arrays of strings for repeated keys); coerce them
// to the declared types for checking. Routes still read req.query themselves.
const queryAjv = makeAjv({ coerceTypes: 'array' })
const queryValidators = new Map()

function describeError(err) {
  const name = err.keyword === 'required' ? err.params.missingProperty : err.instancePath.split('/')[1] || 'query'
  if (err.keyword === 'required') return `query parameter "${name}" is required`
  return `query parameter "${name}" ${err.message}`
}

/** Express middleware: 400 when a known query parameter breaks the operation's schema. */
function validateQuery(operationId) {
  if (!queryValidators.has(operationId)) {
    queryValidators.set(operationId, queryAjv.compile(querySchema(operationId)))
  }
  const validate = queryValidators.get(operationId)
  return (req, res, next) => {
    // Validate a copy: coercion rewrites values in place.
    const copy = structuredClone({ ...req.query })
    if (validate(copy)) return next()
    next(new HttpError(400, describeError(validate.errors[0])))
  }
}

let responseAjv
const responseValidators = new Map()

/**
 * Check a response body against the spec (used by the contract tests). Returns
 * null when it matches, or the Ajv errors.
 */
function checkResponse(operationId, status, body, contentType = 'application/json') {
  responseAjv ??= makeAjv({ allErrors: true })
  const key = `${operationId} ${status} ${contentType}`
  if (!responseValidators.has(key)) {
    const { op, pointer } = findOperation(operationId)
    const statusKey = op.responses[status] ? String(status) : 'default'
    if (!op.responses[statusKey]) throw new Error(`${operationId} documents no ${status} response`)
    const { node: response, pointer: responsePointer } = deref(
      op.responses[statusKey],
      `${pointer}/responses/${statusKey}`,
    )
    if (!response.content?.[contentType]) throw new Error(`${operationId} ${status} has no ${contentType} body`)
    const schemaPointer = `${responsePointer}/content/${escapePointer(contentType)}/schema`
    responseValidators.set(key, responseAjv.compile({ $ref: toRef(schemaPointer) }))
  }
  const validate = responseValidators.get(key)
  return validate(body) ? null : validate.errors
}

module.exports = { spec, version, major, validateQuery, checkResponse, findOperation }
