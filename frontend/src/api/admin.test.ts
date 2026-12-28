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
import { fetchUsers, setAccess } from './admin'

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
