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

// GET /installations: a query string in, a page of installations out.

import { BadRequestError } from '@elitebgs/service'

import { findInstallationsPage } from '../data/installations.ts'
import type { ApiPage } from '../data/pg.ts'

import { type ApiQuery, hasFilter, lowerList, optionalList, pageLimit, pageOf } from './query.ts'

/** The installations matching `q`; throws BadRequestError for a query the API refuses. */
export async function listInstallations(q: ApiQuery): Promise<ApiPage> {
  const filter = {
    ids: optionalList(q.id),
    names: lowerList(q.name),
    systems: lowerList(q.system),
    systemIds: optionalList(q.systemId),
    factionNames: lowerList(q.faction),
    factionIds: optionalList(q.factionId),
  }
  if (!hasFilter(filter)) {
    throw new BadRequestError('Add at least 1 query parameter to limit traffic')
  }
  return findInstallationsPage(filter, { page: pageOf(q), limit: pageLimit(q, { heavy: false }) })
}
