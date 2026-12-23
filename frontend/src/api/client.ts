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

import createClient, { type ClientOptions } from 'openapi-fetch'
import type { components, paths } from './schema'
import { basePath } from './base'

// The public API, typed from the OpenAPI spec (src/api/schema.d.ts is generated from
// openapi/dist/openapi.json with `npm run api:generate`). Paths are relative to <base>/api.
export function createApiClient(options: ClientOptions = {}) {
  return createClient<paths>({
    baseUrl: `${globalThis.location?.origin ?? ''}${basePath}/api`,
    // Look fetch up on each call rather than capturing it now (tests replace it)
    fetch: (request) => globalThis.fetch(request),
    ...options,
  })
}

export const api = createApiClient()

export type Schemas = components['schemas']
export type Tick = Schemas['Tick']
export type System = Schemas['System']
export type Installation = Schemas['Installation']
export type SystemPowerplay = Schemas['SystemPowerplay']
export type Power = Schemas['Power']
export type BoomAcquisitions = Schemas['BoomAcquisitions']
export type BoomAcquisition = Schemas['BoomAcquisition']
export type BoomReinforcements = Schemas['BoomReinforcements']
export type BoomReinforcement = Schemas['BoomReinforcement']
export type SystemFaction = Schemas['SystemFactionRef']
export type SystemConflict = Schemas['SystemConflict']
export type Faction = Schemas['Faction']
export type FactionPresence = Schemas['FactionPresence']
export type FactionConflict = Schemas['FactionConflict']
export type Station = Schemas['Station']
export type ActiveState = Schemas['ActiveState']
export type TrendingState = Schemas['TrendingState']
export type InGameIds = Schemas['InGameIds']
export type ExpansionTargets = Schemas['ExpansionTargets']
export type ExpansionTarget = Schemas['ExpansionTarget']

// The generated page types intersect each list's docs with the generic Page's unknown[]: name
// the element type here, once
export function docsOf<T>(page: { docs?: unknown } | undefined): T[] {
  return (page?.docs as T[] | undefined) ?? []
}

// The name filter for typed text: from 3 characters the API finds it anywhere in the name
// (`contains`); shorter text matches the start of the name (`beginsWith`)
export function nameSearch(text: string): { contains: string } | { beginsWith: string } {
  return text.length >= 3 ? { contains: text } : { beginsWith: text }
}
