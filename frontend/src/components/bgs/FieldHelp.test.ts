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

import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import { VApp, VDataTable } from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { createMemoryHistory, createRouter } from 'vue-router'
import { FIELDS } from '@/fields'
import { routes } from '@/router'
import { expectNoAxeViolations } from '@/test/axe'
import ColumnHeader from './ColumnHeader.vue'
import ColumnsHelp from './ColumnsHelp.vue'
import FieldHelp from './FieldHelp.vue'

// Vuetify positions menus against the visual viewport, which happy-dom lacks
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

// A narrow screen: happy-dom's window is 1024 px wide, so raise the breakpoints above it
const NARROW = { thresholds: { xs: 0, sm: 2000, md: 3000, lg: 4000, xl: 5000, xxl: 6000 } }

async function mountIn(render: () => ReturnType<typeof h>, { narrow = false } = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  const vuetify = createVuetify({ components, directives, ...(narrow ? { display: NARROW } : {}) })
  const wrapper = mount(
    { render: () => h(VApp, render) },
    { attachTo: document.body, global: { plugins: [router, vuetify] } },
  )
  await flushPromises()
  return { wrapper, router }
}

function dialog() {
  return document.body.querySelector<HTMLElement>('[role="dialog"]')
}

describe('FieldHelp', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('opens the field’s description and a link to the Guide when pressed, and closes on Escape', async () => {
    const { wrapper } = await mountIn(() => h(FieldHelp, { field: FIELDS.influence }))
    const button = wrapper.get('button[aria-label="About Influence"]')
    expect(button.attributes('aria-haspopup')).toBe('dialog')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(dialog()).toBeNull()

    await button.trigger('click')
    await flushPromises()
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(dialog()?.getAttribute('aria-label')).toBe('Influence')
    expect(dialog()?.textContent).toContain(FIELDS.influence.description)
    const link = dialog()?.querySelector('a')
    expect(link?.textContent?.trim()).toBe('More about influence in the Guide')
    expect(link?.getAttribute('href')).toBe('/guide#influence')
    await expectNoAxeViolations(document.body)

    // Pressed with focus still on the button: it must reach the menu
    await button.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it('has no Guide link for a field without more to say', async () => {
    const { wrapper } = await mountIn(() => h(FieldHelp, { field: FIELDS.population }))
    await wrapper.get('button[aria-label="About Population"]').trigger('click')
    await flushPromises()
    expect(dialog()?.textContent).toContain(FIELDS.population.description)
    expect(dialog()?.querySelector('a')).toBeNull()
  })

  it('does not sort a table when pressed in a sortable column header', async () => {
    const headers = [{ title: FIELDS.influence.label, key: 'influence', sortable: true }]
    const items = [{ influence: 0.2 }, { influence: 0.5 }]
    const { wrapper } = await mountIn(() =>
      h(
        VDataTable,
        { headers, items, mobileBreakpoint: 'sm' },
        {
          'header.influence': ({
            column,
            getSortIcon,
          }: {
            column: { sortable?: boolean }
            getSortIcon: (c: unknown) => string
          }) =>
            h(ColumnHeader, { field: FIELDS.influence, sortIcon: column.sortable ? getSortIcon(column) : undefined }),
        },
      ),
    )
    const header = wrapper.get('th')
    // Vuetify leaves aria-sort out until the column is sorted
    expect(header.attributes('aria-sort')).toBeUndefined()
    const help = wrapper.get('th button[aria-label="About Influence"]')
    await help.trigger('click')
    await help.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(header.attributes('aria-sort')).toBeUndefined()
    expect(dialog()).not.toBeNull()
    // The header itself still sorts
    await header.trigger('click')
    expect(header.attributes('aria-sort')).toBe('ascending')
  })
})

describe('ColumnsHelp', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('explains every column once on a narrow screen, and is absent on a wide one', async () => {
    const fields = [FIELDS.faction, FIELDS.influence]
    const wide = await mountIn(() => h(ColumnsHelp, { fields }))
    expect(wide.wrapper.find('button').exists()).toBe(false)
    document.body.innerHTML = ''

    const { wrapper } = await mountIn(() => h(ColumnsHelp, { fields }), { narrow: true })
    const button = wrapper.get('button')
    expect(button.text()).toBe('About these columns')
    await button.trigger('click')
    await flushPromises()
    const terms = [...(dialog()?.querySelectorAll('dt') ?? [])].map((dt) => dt.textContent)
    expect(terms).toEqual(['Faction', 'Influence'])
    expect(dialog()?.querySelector('a')?.getAttribute('href')).toBe('/guide#influence')
    await expectNoAxeViolations(document.body)
  })
})
