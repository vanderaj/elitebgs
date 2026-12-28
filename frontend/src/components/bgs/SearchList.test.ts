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

import { createTestingPinia } from '@pinia/testing'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import SearchList, { type SearchRequest, type SearchRow } from './SearchList.vue'
import { FIELDS } from '@/fields'

interface Item {
  _id: string
  name: string
}

function settle() {
  return vi.advanceTimersByTimeAsync(0)
}

async function setup(
  path: string,
  search: (request: SearchRequest) => Promise<{ docs: Item[]; total: number } | null>,
  extra: { filters?: string[]; filterText?: string } = {},
) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/systems', name: 'systems', component: { template: '<div />' } },
      { path: '/systems/:systemId', name: 'system-detail', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  const wrapper = mount(SearchList, {
    props: {
      title: 'Systems',
      searchLabel: 'System name',
      example: 'Sol',
      noun: 'systems',
      headers: [{ title: 'System', field: FIELDS.system, key: 'name', sortable: false }],
      search,
      toRow: ((item: Item): SearchRow => ({ id: item._id, name: item.name })) as (item: unknown) => SearchRow,
      itemRoute: (id: string) => ({ name: 'system-detail', params: { systemId: id } }),
      ...extra,
    },
    global: { plugins: [router, createTestingPinia({ createSpy: vi.fn }), createVuetify({ components, directives })] },
  })
  await settle()
  return { router, wrapper }
}

describe('SearchList', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('searches with the query and page in the URL, and links each result', async () => {
    const search = vi.fn(() => Promise.resolve({ docs: [{ _id: 'abc', name: 'Sol' }], total: 11 }))
    const { wrapper } = await setup('/systems?q=so&page=2', search)
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ page: 2, text: 'so' }))
    expect(wrapper.get('[role="status"]').text()).toBe('Systems matching “so”: 11 to 11 of 11.')
    expect(wrapper.get('a[href="/systems/abc"]').text()).toBe('Sol')
  })

  it('keeps the page size in the URL, offering 25 and 50 only when there is more than one page', async () => {
    const search = vi.fn(() => Promise.resolve({ docs: [{ _id: 'abc', name: 'Sol' }], total: 60 }))
    const { router, wrapper } = await setup('/systems?q=so&page=2&limit=25', search)
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ page: 2, limit: 25 }))
    expect(wrapper.get('[role="status"]').text()).toBe('Systems matching “so”: 26 to 26 of 60.')
    const table = wrapper.findComponent({ name: 'VDataTableServer' })
    expect(table.props('itemsPerPageOptions')).toEqual([10, 25, 50])
    // Another size starts again at page 1; the default stays out of the URL
    table.vm.$emit('update:itemsPerPage', 50)
    await settle()
    expect(router.currentRoute.value.query).toEqual({ q: 'so', limit: '50' })
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, limit: 50 }))
    table.vm.$emit('update:itemsPerPage', 10)
    await settle()
    expect(router.currentRoute.value.query).toEqual({ q: 'so' })
  })

  it('treats a page size the API does not serve as 10, and offers no choice for one page', async () => {
    const search = vi.fn(() => Promise.resolve({ docs: [{ _id: 'abc', name: 'Sol' }], total: 3 }))
    const { wrapper } = await setup('/systems?limit=1000', search)
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }))
    expect(wrapper.findComponent({ name: 'VDataTableServer' }).props('itemsPerPageOptions')).toEqual([10])
  })

  it('puts a new search in the URL after a pause, back on page 1', async () => {
    const search = vi.fn(() => Promise.resolve({ docs: [], total: 0 }))
    const { router, wrapper } = await setup('/systems?page=3', search)
    await wrapper.get('input').setValue('  Qa  ')
    await vi.advanceTimersByTimeAsync(299)
    expect(router.currentRoute.value.query).toEqual({ page: '3' })
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(router.currentRoute.value.query).toEqual({ q: 'Qa' })
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, text: 'Qa' }))
    expect(wrapper.get('[role="status"]').text()).toBe('No systems match “Qa”.')
  })

  it('shows the latest search when an older answer arrives last', async () => {
    const answers: Array<(value: { docs: Item[]; total: number }) => void> = []
    const search = vi.fn<(request: SearchRequest) => Promise<{ docs: Item[]; total: number }>>(
      () => new Promise((resolve) => answers.push(resolve)),
    )
    const { router, wrapper } = await setup('/systems?q=a', search)
    await router.replace({ query: { q: 'b' } })
    await settle()
    // The older search is aborted, not just ignored
    expect(search.mock.calls.map(([request]) => request.signal.aborted)).toEqual([true, false])
    answers[1]!({ docs: [{ _id: 'b1', name: 'Beta' }], total: 1 })
    await settle()
    answers[0]!({ docs: [{ _id: 'a1', name: 'Alpha' }], total: 1 })
    await settle()
    expect(wrapper.text()).toContain('Beta')
    expect(wrapper.text()).not.toContain('Alpha')
  })

  it('passes the page’s own filters from the URL, and searches again when one changes', async () => {
    const search = vi.fn(() => Promise.resolve({ docs: [{ _id: 'abc', name: 'Sol' }], total: 1 }))
    const { router, wrapper } = await setup('/systems?faction=Alpha%20Union&other=x', search, {
      filters: ['faction'],
      filterText: ' owned by Alpha Union',
    })
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { faction: 'Alpha Union' } }))
    expect(wrapper.get('[role="status"]').text()).toBe('Systems owned by Alpha Union: 1 to 1 of 1.')
    // A key that isn't one of the page's filters changes nothing
    await router.replace({ query: { faction: 'Alpha Union', other: 'y' } })
    await settle()
    expect(search).toHaveBeenCalledTimes(1)
    await router.replace({ query: { faction: 'Beta Corp' } })
    await settle()
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ filters: { faction: 'Beta Corp' } }))
  })

  it('says when the search failed', async () => {
    const { wrapper } = await setup('/systems', () => Promise.resolve(null))
    expect(wrapper.get('[role="status"]').text()).toBe('The search failed. Try again later.')
  })
})
