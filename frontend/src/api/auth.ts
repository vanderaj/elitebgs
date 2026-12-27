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

import { sitePath } from '@/api/base'
import type { Power } from '@/api/client'

// The site's own login endpoints (/auth/*). They are not part of the public API, so they are
// not in the OpenAPI spec.

export type Access = 'NORMAL' | 'BANNED' | 'ADMIN'

// A faction, system or station the user monitors
export interface MonitoredEntity {
  id: string
  name: string
  name_lower: string
  /** a monitored faction's systems the user chose to hide */
  hidden_systems?: string[]
}

// A faction the user's squadron supports; one may be its primary faction
export interface SupportedEntity extends MonitoredEntity {
  primary?: true
}

export interface AuthUser {
  _id: string
  id: string
  username: string
  discriminator?: string
  avatar?: string
  access: Access
  factions?: MonitoredEntity[]
  systems?: MonitoredEntity[]
  stations?: MonitoredEntity[]
  /** the PowerPlay power the user has pledged to; null or missing for none */
  power?: Power | null
  /** the factions the user's squadron supports, the primary one first */
  supported_factions?: SupportedEntity[]
  /** the factions the user's squadron works against */
  enemy_factions?: MonitoredEntity[]
}

export type MonitorKind = 'factions' | 'systems'

const MONITOR_PARAM: Record<MonitorKind, string> = { factions: 'faction', systems: 'system' }

// The account routes answer true on success and false (still 200) on failure
async function succeeded(response: Response) {
  return response.ok && (await response.json()) === true
}

// JSON only: the server refuses other bodies, and changes from other sites (CSRF)
export async function monitor(kind: MonitorKind, id: string, fetchFn: Fetch = fetch): Promise<boolean> {
  return succeeded(
    await fetchFn(sitePath(`/auth/user/monitor/${kind}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The route takes a comma-separated string of ids (a list would be read as none)
      body: JSON.stringify({ [kind]: id }),
    }),
  )
}

export async function unmonitor(kind: MonitorKind, id: string, fetchFn: Fetch = fetch): Promise<boolean> {
  return succeeded(
    await fetchFn(sitePath(`/auth/user/monitor/${kind}?${new URLSearchParams({ [MONITOR_PARAM[kind]]: id })}`), {
      method: 'DELETE',
    }),
  )
}

type Fetch = typeof fetch

// The systems of a monitored faction to hide, replacing the earlier list (empty shows them all)
export async function hideSystems(factionId: string, systemIds: string[], fetchFn: Fetch = fetch): Promise<boolean> {
  return succeeded(
    await fetchFn(sitePath('/auth/user/monitor/factions/hidden'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ faction: factionId, systems: systemIds }),
    }),
  )
}

// The PowerPlay power the user pledges to, or null for none
export async function pledge(power: Power | null, fetchFn: Fetch = fetch): Promise<boolean> {
  return succeeded(
    await fetchFn(sitePath('/auth/user/power'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ power }),
    }),
  )
}

// The squadron's factions by id, replacing the earlier lists: a primary (or null) and up to ten
// more supported, up to ten worked against, none on both sides
export interface SquadronChoice {
  primary: string | null
  supported: string[]
  enemies: string[]
}

export async function saveSquadron(choice: SquadronChoice, fetchFn: Fetch = fetch): Promise<boolean> {
  return succeeded(
    await fetchFn(sitePath('/auth/user/squadron'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(choice),
    }),
  )
}

// Deletes an account: users may delete their own, administrators anyone's. The server ends every
// session of that account; when it is the caller's own, the caller is logged out.
export async function deleteAccount(userId: string, fetchFn: Fetch = fetch): Promise<boolean> {
  return succeeded(
    await fetchFn(sitePath(`/auth/user/delete?${new URLSearchParams({ userid: userId })}`), { method: 'DELETE' }),
  )
}

export async function fetchAuthenticated(fetchFn: Fetch = fetch): Promise<boolean> {
  const response = await fetchFn(sitePath('/auth/check'))
  return response.ok && (await response.json()) === true
}

function isAuthUser(value: unknown): value is AuthUser {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as AuthUser).id === 'string' &&
    typeof (value as AuthUser).username === 'string'
  )
}

// The logged-in user, or null (the endpoint answers {} when nobody is logged in)
export async function fetchAuthUser(fetchFn: Fetch = fetch): Promise<AuthUser | null> {
  const response = await fetchFn(sitePath('/auth/user'))
  if (!response.ok) return null
  const body: unknown = await response.json()
  return isAuthUser(body) ? body : null
}

export const loginUrl = sitePath('/auth/discord')

// Logs out (a POST, so other sites can't log users out with a link). Answers whether it worked.
export async function logout(fetchFn: Fetch = fetch): Promise<boolean> {
  return succeeded(await fetchFn(sitePath('/auth/logout'), { method: 'POST' }))
}
