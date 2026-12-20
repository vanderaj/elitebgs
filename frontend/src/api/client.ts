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

// The public API, typed from the OpenAPI spec (src/api/schema.d.ts is generated from
// openapi/dist/openapi.json with `npm run api:generate`). Paths are relative to /api.
export const createApiClient = (options: ClientOptions = {}) =>
  createClient<paths>({
    baseUrl: `${globalThis.location?.origin ?? ''}/api`,
    // Look fetch up on each call rather than capturing it now (tests replace it)
    fetch: (request) => globalThis.fetch(request),
    ...options
  })

export const api = createApiClient()

export type Schemas = components['schemas']
export type Tick = Schemas['Tick']
