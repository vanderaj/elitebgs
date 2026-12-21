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

// The settings row (configs): the EDDN software filters the listener applies and the Discord
// ids guild_bot uses. Migration 0002 creates it; it is edited in place (CONTRIBUTING.md, "The configs row").

import type { Kysely } from 'kysely'

import type { ConfigRow, Database } from './schema.ts'

/** The settings row. Throws when it is missing, which only a damaged database allows. */
export async function getConfig(db: Kysely<Database>): Promise<ConfigRow> {
  const config = await db.selectFrom('configs').selectAll().executeTakeFirst()
  if (!config) throw new Error('The configs row is missing (run npm run db:migrate)')
  return config
}
