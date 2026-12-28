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
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import InstallationOwnerDialog from './InstallationOwnerDialog.vue'
import SystemAssets from './SystemAssets.vue'

const api = vi.hoisted(() => ({ GET: vi.fn() }))
vi.mock('@/api/client', async (original) => ({ ...(await original<object>()), api }))
const owners = vi.hoisted(() => ({ setInstallationOwner: vi.fn() }))
vi.mock('@/api/installations', () => owners)

// Vuetify positions dialogs against the visual viewport, which happy-dom lacks
beforeAll(() => {
  vi.stubGlobal('visualViewport', {
    width: 1024,
    height: 768,
    scale: 1,
    offsetLeft: 0,
    offsetTop: 0,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })
})

const FACTIONS = [
  { id: 'f1', name: 'Colonia Council' },
  { id: 'f2', name: 'Jaques' },
]

const STATION = {
  _id: 's1',
  name: 'Jaques Station',
  type: 'orbis',
  controlling_minor_faction_cased: 'Colonia Council',
  controlling_minor_faction_id: 'f1',
  distance_from_star: 1086.6,
}
const STATIONS = [STATION]
const INSTALLATIONS = [
  { _id: 'i1', name: 'Phoenix Park', identified: true, last_seen: '2026-12-23T01:00:00Z' },
  {
    _id: 'i2',
    name: 'Empyrean Transmittal Hub',
    identified: false,
    controlling_minor_faction_cased: 'Colonia Council',
    controlling_minor_faction_id: 'f1',
    last_seen: '2026-12-22T01:00:00Z',
  },
]

function answers({
  stations = STATIONS,
  installations = INSTALLATIONS,
}: { stations?: object[]; installations?: object[] } = {}) {
  api.GET.mockImplementation((path: string) =>
    Promise.resolve({
      data:
        path === '/ebgs/v6/installations'
          ? { docs: installations, total: installations.length }
          : { docs: stations, total: stations.length },
    }),
  )
}

async function mountAssets({ access }: { access?: 'NORMAL' | 'BANNED' } = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const user = access ? { _id: 'u1', id: '1', username: 'Cmdr', access, factions: [], systems: [] } : null
  const wrapper = mount(SystemAssets, {
    props: { systemId: 'sys1', name: 'Colonia', factions: FACTIONS },
    attachTo: document.body,
    global: {
      plugins: [
        router,
        createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState: { auth: { user, loaded: true } } }),
        createVuetify({ components, directives }),
      ],
    },
  })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('SystemAssets', () => {
  it('lists the system’s stations and installations, with what is known of each owner', async () => {
    answers()
    const wrapper = await mountAssets()
    // Stations start in type order (orbital, planetary, settlements), 10 to a page
    expect(api.GET).toHaveBeenCalledWith(
      '/ebgs/v6/stations',
      expect.objectContaining({
        params: { query: { systemId: ['sys1'], page: 1, limit: 10, sort: 'type', order: 'asc' } },
      }),
    )
    expect(api.GET).toHaveBeenCalledWith(
      '/ebgs/v6/installations',
      expect.objectContaining({ params: { query: { systemId: ['sys1'], page: 1, limit: 10 } } }),
    )
    const [stations, installations] = wrapper.findAll('table')
    expect(stations?.attributes('aria-label')).toBe('Colonia: stations')
    expect(wrapper.get('a[href="/stations/s1"]').text()).toBe('Jaques Station')
    expect(stations?.text()).toContain('1,087 ls')
    const rows = installations?.findAll('tbody tr') ?? []
    expect(rows[0]?.text()).toContain('Phoenix Park')
    expect(rows[0]?.text()).toContain('Yes, by a signal scan')
    expect(rows[0]?.text()).toContain('Unknown')
    expect(rows[1]?.text()).toContain('Not yet: named as a conflict stake')
    expect(rows[1]?.find('a[href="/factions/f1"]').text()).toBe('Colonia Council')
    await expectNoAxeViolations(wrapper.element)
  })

  it('sorts the stations by a column on the server, either way, and pages by 10, 25 or 50', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...STATION,
      _id: `s${String(i)}`,
      name: `Port ${String(i)}`,
    }))
    answers({ stations: many })
    const wrapper = await mountAssets()
    const stationQueries = () =>
      api.GET.mock.calls
        .filter(([path]) => path === '/ebgs/v6/stations')
        .map(([, options]) => (options as { params: { query: Record<string, unknown> } }).params.query)
    const header = (label: string) => {
      const th = wrapper.findAll('th').find((cell) => cell.text().startsWith(label))
      if (!th) throw new Error(`no ${label} column`)
      return th
    }
    // The owner column is called Station owner here
    expect(header('Station owner').exists()).toBe(true)
    await header('Station owner').trigger('click')
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ sort: 'owner', order: 'asc', page: 1 })
    await header('Station owner').trigger('click')
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ sort: 'owner', order: 'desc' })
    // Clicking again keeps an order (must-sort) rather than dropping it
    await header('Distance from star').trigger('click')
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ sort: 'distance', order: 'asc' })

    const table = wrapper.findAllComponents({ name: 'VDataTableServer' })[0]
    expect(table?.props('itemsPerPageOptions')).toEqual([10, 25, 50])
    table?.vm.$emit('update:itemsPerPage', 25)
    await flushPromises()
    expect(stationQueries().at(-1)).toMatchObject({ limit: 25, page: 1, sort: 'distance' })
    // The installations, one page of them, offer no other size
    expect(wrapper.findAllComponents({ name: 'VDataTableServer' })[1]?.props('itemsPerPageOptions')).toEqual([10])
  })

  it('says what reported each owner, and asks anonymous visitors to log in to set one', async () => {
    answers({
      installations: [
        {
          ...INSTALLATIONS[1],
          _id: 'i2',
          name: 'Empyrean Transmittal Hub',
          controlling_minor_faction_source: 'commander',
        },
      ],
    })
    const wrapper = await mountAssets()
    const installations = wrapper.findAll('table')[1]
    expect(installations?.text()).toContain('Set by a commander')
    expect(wrapper.find('button[aria-label^="Set the owner"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Know who owns an installation? Log in to set its owner.')
  })

  it('lets a logged-in commander set an owner from the system’s factions, then shows the new one', async () => {
    answers()
    owners.setInstallationOwner.mockResolvedValue({ ok: true, changed: true })
    const wrapper = await mountAssets({ access: 'NORMAL' })
    expect(wrapper.text()).not.toContain('Log in to set its owner')
    const calls = () => api.GET.mock.calls.filter(([path]) => path === '/ebgs/v6/installations').length
    const before = calls()
    await wrapper.get('button[aria-label="Set the owner of Phoenix Park"]').trigger('click')
    await flushPromises()
    const dialog = document.querySelector('.v-overlay-container .v-dialog')
    expect(dialog?.textContent).toContain('Who owns Phoenix Park?')
    // Choose the second faction from the select's list
    const select = wrapper.findComponent(InstallationOwnerDialog).findComponent({ name: 'VSelect' })
    expect(select.props('items')).toEqual(FACTIONS)
    select.vm.$emit('update:modelValue', 'f2')
    await flushPromises()
    const save = [...document.querySelectorAll<HTMLButtonElement>('.v-overlay-container button')].find((b) =>
      b.textContent.includes('Save owner'),
    )
    save?.click()
    await flushPromises()
    expect(owners.setInstallationOwner).toHaveBeenCalledWith('i1', 'f2')
    expect(calls()).toBe(before + 1)
  })

  it('shows why the owner could not be set, and offers no editing to a banned account', async () => {
    answers()
    owners.setInstallationOwner.mockResolvedValue({
      ok: false,
      message: 'That faction is not in the installation’s system',
    })
    const wrapper = await mountAssets({ access: 'NORMAL' })
    await wrapper.get('button[aria-label="Set the owner of Phoenix Park"]').trigger('click')
    await flushPromises()
    wrapper
      .findComponent(InstallationOwnerDialog)
      .findComponent({ name: 'VSelect' })
      .vm.$emit('update:modelValue', 'f1')
    await flushPromises()
    ;[...document.querySelectorAll<HTMLButtonElement>('.v-overlay-container button')]
      .find((b) => b.textContent.includes('Save owner'))
      ?.click()
    await flushPromises()
    expect(document.querySelector('.v-overlay-container')?.textContent).toContain(
      'That faction is not in the installation’s system',
    )
    wrapper.unmount()
    document.body.innerHTML = ''
    const banned = await mountAssets({ access: 'BANNED' })
    expect(banned.find('button[aria-label^="Set the owner"]').exists()).toBe(false)
  })

  it('says when no installation has been seen yet', async () => {
    answers({ installations: [] })
    const wrapper = await mountAssets()
    const statuses = wrapper.findAll('[role="status"]').map((s) => s.text())
    expect(statuses[1]).toBe(
      'No installations seen here yet. They are listed once a commander’s signal scan or a conflict names them.',
    )
    expect(wrapper.findAll('table')).toHaveLength(1)
  })
})
