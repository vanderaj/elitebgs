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

import { describe, expect, it, vi } from 'vitest'
import { fetchOwnerChanges, fetchUsers, revertOwnerChange, setAccess } from './admin'
import { setInstallationOwner } from './installations'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('admin users API', () => {
  it('asks for a page, and a search only when there is one', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json({ docs: [], total: 0 })))
    await fetchUsers({ page: 2, beginsWith: '' }, fetchFn)
    await fetchUsers({ page: 1, beginsWith: 'cmdr' }, fetchFn)
    await fetchUsers({ page: 1, limit: 10, beginsWith: '' }, fetchFn)
    await fetchUsers({ page: 3, limit: 25, beginsWith: '' }, fetchFn)
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([
      '/frontend/users?page=2',
      '/frontend/users?page=1&beginsWith=cmdr',
      '/frontend/users?page=1',
      '/frontend/users?page=3&limit=25',
    ])
  })

  it('throws when the server refuses the list', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json({ message: 'Admin access required' }, 403)))
    await expect(fetchUsers({ page: 1, beginsWith: '' }, fetchFn)).rejects.toThrow('users: 403')
  })

  it('sends the access change as JSON with the fields the server checks', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json(true)))
    const user = { _id: 'rec1', id: '123', username: 'cmdr', access: 'NORMAL' as const }
    expect(await setAccess(user, 'BANNED', fetchFn)).toBe(true)
    const init = fetchFn.mock.calls[0]![1]!
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body as string)).toEqual({
      _id: 'rec1',
      username: 'cmdr',
      discriminator: '',
      access: 'BANNED',
    })
  })
})

describe('installation owners API', () => {
  it('sets an owner, saying whether it changed, or why not', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json({ result: 'changed' })))
    expect(await setInstallationOwner('i/1', 'f1', fetchFn)).toEqual({ ok: true, changed: true })
    const [url, init] = fetchFn.mock.calls[0] ?? []
    expect(url).toBe('/frontend/installations/i%2F1/owner')
    expect(init).toMatchObject({ method: 'PUT', body: JSON.stringify({ factionId: 'f1' }) })
    fetchFn.mockResolvedValueOnce(json({ message: 'That faction is not in the installation’s system' }, 400))
    expect(await setInstallationOwner('i1', 'f9', fetchFn)).toEqual({
      ok: false,
      message: 'That faction is not in the installation’s system',
    })
    fetchFn.mockResolvedValueOnce(json({ message: 'Not logged in' }, 401))
    expect(await setInstallationOwner('i1', 'f1', fetchFn)).toEqual({
      ok: false,
      message: 'Log in again to set the owner.',
    })
  })

  it('lists and reverts commanders’ changes', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(json({ docs: [], total: 3 })))
    expect(await fetchOwnerChanges({ page: 2, limit: 25 }, fetchFn)).toEqual({ docs: [], total: 3 })
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/frontend/installation-owner-changes?page=2&limit=25')
    fetchFn.mockResolvedValueOnce(json({ result: 'reverted' }))
    expect(await revertOwnerChange('c1', fetchFn)).toEqual({ ok: true })
    expect(fetchFn.mock.calls[1]?.[1]).toMatchObject({ method: 'POST' })
    fetchFn.mockResolvedValueOnce(json({ message: 'A newer report has changed the owner since' }, 409))
    expect(await revertOwnerChange('c1', fetchFn)).toEqual({
      ok: false,
      message: 'A newer report has changed the owner since',
    })
  })
})
