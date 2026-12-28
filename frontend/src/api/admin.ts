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

// The administrators' endpoints (/frontend/users, /frontend/health, /frontend/installation-owner-changes). Like
// /auth/*, they are the site's own and not part of the public API.

import type { Access, AuthUser } from '@/api/auth'
import { sitePath } from '@/api/base'

export type AdminUser = AuthUser

export interface UserPage {
  docs: AdminUser[]
  total: number
}

type Fetch = typeof fetch

/** A page of users whose user name or Discord id begins with `beginsWith` ('' for everyone) */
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

/** A commander's change of an installation's owner, as the admin page lists it */
export interface OwnerChange {
  _id: string
  installation_id: string
  installation: string
  system_id: string
  system: string
  faction_id: string
  faction: string
  previous_faction_id: string | null
  previous_faction: string | null
  previous_source: 'conflict' | 'commander' | null
  /** null once the account is deleted */
  user_id: string | null
  username: string | null
  changed_at: string
  reverted_at: string | null
  reverted_by_username: string | null
  /** whether the installation still has this change's owner, so it can be reverted */
  current: boolean
}

export interface OwnerChangePage {
  docs: OwnerChange[]
  total: number
}

/** A page of commanders' owner changes, newest first */
export async function fetchOwnerChanges(
  { page, limit, signal }: { page: number; limit?: number; signal?: AbortSignal },
  fetchFn: Fetch = fetch,
): Promise<OwnerChangePage> {
  const query = new URLSearchParams({ page: String(page) })
  if (limit !== undefined && limit !== 10) query.set('limit', String(limit))
  const response = await fetchFn(sitePath(`/frontend/installation-owner-changes?${query}`), { signal: signal ?? null })
  if (!response.ok) throw new Error(`owner changes: ${response.status}`)
  const body = (await response.json()) as Partial<OwnerChangePage>
  return { docs: body.docs ?? [], total: body.total ?? 0 }
}

/** Put back what a change replaced: 'reverted', or why it couldn't be (a newer report, already reverted) */
export async function revertOwnerChange(
  id: string,
  fetchFn: Fetch = fetch,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const response = await fetchFn(sitePath(`/frontend/installation-owner-changes/${encodeURIComponent(id)}/revert`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (response.ok) return { ok: true }
  const body = (await response.json().catch(() => ({}))) as { message?: unknown }
  return { ok: false, message: typeof body.message === 'string' ? body.message : 'The change could not be reverted.' }
}
