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

// The OpenAPI 3.1 spec (openapi/, bundled to openapi/dist/openapi.json) is the source
// of truth for the public API. This module serves it and validates query parameters
// against it, so the docs and the checks cannot drift apart.

import fs from 'node:fs'
import path from 'node:path'

import Ajv2020Module, { type ErrorObject, type Options, type ValidateFunction } from 'ajv/dist/2020.js'
import addFormatsModule from 'ajv-formats'
import type { RequestHandler } from 'express'

import { HttpError } from '../utilities/http_error.ts'

// Both are CommonJS packages whose types declare an ES default export, so TypeScript (NodeNext)
// sees the default under .default; Node provides it there too.
const Ajv2020 = Ajv2020Module.default
const addFormats = addFormatsModule.default

/** The parts of an OpenAPI document this module reads. */
interface Parameter {
  $ref?: string
  name: string
  in: string
  required?: boolean
}

interface Response {
  $ref?: string
  content?: Record<string, unknown>
}

export interface Operation {
  operationId?: string
  parameters?: Parameter[]
  responses: Record<string, Response>
}

export interface Spec {
  info: { version: string; termsOfService?: string } & Record<string, unknown>
  paths: Record<string, Record<string, Operation>>
  [key: string]: unknown
}

const SPEC_ID = 'openapi'
export const spec = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', '..', 'openapi', 'dist', 'openapi.json'), 'utf8'),
) as Spec

// Semantic Versioning: the full version is info.version, and only its major is in the paths
export const version = spec.info.version
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`OpenAPI info.version ${version} is not MAJOR.MINOR.PATCH`)
export const major = Number(version.split('.')[0])
for (const p of Object.keys(spec.paths)) {
  const m = /^\/ebgs\/v(\d+)\//.exec(p)
  if (m && Number(m[1]) !== major)
    throw new Error(`OpenAPI path ${p} is not under /ebgs/v${String(major)} (info.version ${version})`)
}

/** Ajv that knows the whole spec, so `openapi#/components/...` references resolve. */
function makeAjv(options: Options): InstanceType<typeof Ajv2020> {
  // strict: false because OpenAPI adds keywords (examples on parameters, contentMediaType, ...)
  const ajv = new Ajv2020({ strict: false, allErrors: false, validateSchema: false, ...options })
  addFormats(ajv)
  ajv.addSchema(spec, SPEC_ID)
  return ajv
}

const escapePointer = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1')
// Ajv reads `$ref` as a URI, so characters such as { } in path names must be percent-encoded.
const toRef = (pointer: string) =>
  SPEC_ID +
  pointer
    .split('/')
    .map((s, i) => (i ? encodeURIComponent(s) : s))
    .join('/')

/** Find an operation by operationId: its spec path, method and JSON pointer. */
export function findOperation(operationId: string): { path: string; method: string; op: Operation; pointer: string } {
  for (const [p, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (op.operationId === operationId) {
        return { path: p, method, op, pointer: `#/paths/${escapePointer(p)}/${method}` }
      }
    }
  }
  throw new Error(`No operation ${operationId} in the OpenAPI spec`)
}

/** Resolve a local `#/...` pointer in the spec; returns the value and its pointer. */
function deref<T extends { $ref?: string }>(node: T, pointer: string): { node: T; pointer: string } {
  if (!node.$ref) return { node, pointer }
  const ref = node.$ref
  const value = ref
    .slice(2)
    .split('/')
    .reduce<unknown>((obj, key) => (obj as Record<string, unknown>)[key.replace(/~1/g, '/').replace(/~0/g, '~')], spec)
  return { node: value as T, pointer: ref }
}

/** A JSON schema for an operation's query string, built from its parameter list. */
function querySchema(operationId: string): object {
  const { op, pointer } = findOperation(operationId)
  const properties: Record<string, { $ref: string }> = {}
  const required: string[] = []
  for (const [i, raw] of (op.parameters ?? []).entries()) {
    const { node: param, pointer: paramPointer } = deref(raw, `${pointer}/parameters/${String(i)}`)
    if (param.in !== 'query') continue
    properties[param.name] = { $ref: toRef(`${paramPointer}/schema`) }
    if (param.required) required.push(param.name)
  }
  // Unknown parameters are ignored, as the spec says, so older clients keep working.
  return { type: 'object', properties, required }
}

// Query values arrive as strings (or arrays of strings for repeated keys); coerce them
// to the declared types for checking. Routes still read req.query themselves.
const queryAjv = makeAjv({ coerceTypes: 'array' })
const queryValidators = new Map<string, ValidateFunction>()

function describeError(err: ErrorObject): string {
  if (err.keyword === 'required') return `query parameter "${String(err.params.missingProperty)}" is required`
  const segment = err.instancePath.split('/')[1]
  const name = segment === undefined || segment === '' ? 'query' : segment
  return `query parameter "${name}" ${err.message ?? 'is invalid'}`
}

/** Express middleware: 400 when a known query parameter breaks the operation's schema. */
export function validateQuery(operationId: string): RequestHandler {
  let validate = queryValidators.get(operationId)
  if (!validate) {
    validate = queryAjv.compile(querySchema(operationId))
    queryValidators.set(operationId, validate)
  }
  const check = validate
  return (req, _res, next) => {
    // Validate a copy: coercion rewrites values in place.
    const copy = structuredClone({ ...req.query })
    if (check(copy)) {
      next()
      return
    }
    const error = check.errors?.[0]
    next(new HttpError(400, error ? describeError(error) : 'invalid query string'))
  }
}

let responseAjv: InstanceType<typeof Ajv2020> | undefined
const responseValidators = new Map<string, ValidateFunction>()

/**
 * Check a response body against the spec (used by the contract tests). Returns
 * null when it matches, or the Ajv errors.
 */
export function checkResponse(
  operationId: string,
  status: number,
  body: unknown,
  contentType = 'application/json',
): ErrorObject[] | null {
  responseAjv ??= makeAjv({ allErrors: true })
  const key = `${operationId} ${String(status)} ${contentType}`
  let validate = responseValidators.get(key)
  if (!validate) {
    const { op, pointer } = findOperation(operationId)
    const statusKey = op.responses[status] ? String(status) : 'default'
    const documented = op.responses[statusKey]
    if (!documented) throw new Error(`${operationId} documents no ${String(status)} response`)
    const { node: response, pointer: responsePointer } = deref(documented, `${pointer}/responses/${statusKey}`)
    if (!response.content?.[contentType]) throw new Error(`${operationId} ${String(status)} has no ${contentType} body`)
    const schemaPointer = `${responsePointer}/content/${escapePointer(contentType)}/schema`
    validate = responseAjv.compile({ $ref: toRef(schemaPointer) })
    responseValidators.set(key, validate)
  }
  return validate(body) ? null : (validate.errors ?? [])
}
