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

// The administrators' endpoints (/frontend/users, /frontend/health). Like /auth/*, they are the site's own and
// not part of the public API.

import type { Access, AuthUser } from '@/api/auth'
import { sitePath } from '@/api/base'

export type AdminUser = AuthUser

export interface UserPage {
  docs: AdminUser[]
  total: number
}

type Fetch = typeof fetch

// One page (10 users) whose user name or Discord id starts with beginsWith
/** A page of users whose names begin with `beginsWith` ('' for everyone) */
export interface UserQuery {
  page: number
  /** users per page: 10 (the server's default, left out of the URL), 25 or 50 */
  limit?: number
  beginsWith: string
  signal?: AbortSignal
}

export async function fetchUsers(
  { page, limit, beginsWith, signal }: UserQuery,
  fetchFn: Fetch = fetch,
): Promise<UserPage> {
  const query = new URLSearchParams({ page: String(page) })
  if (limit !== undefined && limit !== 10) query.set('limit', String(limit))
  if (beginsWith) query.set('beginsWith', beginsWith)
  const response = await fetchFn(sitePath(`/frontend/users?${query}`), { signal: signal ?? null })
  if (!response.ok) throw new Error(`users: ${response.status}`)
  const body = (await response.json()) as Partial<UserPage>
  return { docs: body.docs ?? [], total: body.total ?? 0 }
}

// The server checks the user name and discriminator are strings, and writes them back unchanged
export async function setAccess(user: AdminUser, access: Access, fetchFn: Fetch = fetch): Promise<boolean> {
  const response = await fetchFn(sitePath('/frontend/users'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ _id: user._id, username: user.username, discriminator: user.discriminator ?? '', access }),
  })
  return response.ok && (await response.json()) === true
}

export type ServiceStatus = 'up' | 'unhealthy' | 'unreachable' | 'not-configured'

/** One service, as the backend's health check found it; details are what its /health reports */
export interface ServiceHealth {
  name: string
  status: ServiceStatus
  responseMs?: number
  details?: Record<string, unknown>
}

export interface HealthReport {
  checkedAt: string
  services: ServiceHealth[]
}

export async function fetchHealth(
  { signal }: { signal?: AbortSignal } = {},
  fetchFn: Fetch = fetch,
): Promise<HealthReport> {
  const response = await fetchFn(sitePath('/frontend/health'), { signal: signal ?? null })
  if (!response.ok) throw new Error(`health: ${response.status}`)
  const body = (await response.json()) as Partial<HealthReport>
  return { checkedAt: body.checkedAt ?? new Date().toISOString(), services: body.services ?? [] }
}
