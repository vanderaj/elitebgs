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

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { expectNoAxeViolations } from '@/test/axe'
import LoadingOutline from './LoadingOutline.vue'

function mountOutline(shape: 'detail' | 'cards' | 'table' | 'list' | 'chart') {
  return mount(LoadingOutline, {
    props: { shape },
    attachTo: document.body,
    global: { plugins: [createVuetify({ components, directives })] },
  })
}

describe('LoadingOutline', () => {
  it.each(['detail', 'cards', 'table', 'list', 'chart'] as const)(
    'draws the %s outline hidden from screen readers',
    async (shape) => {
      const wrapper = mountOutline(shape)
      expect(wrapper.attributes('aria-hidden')).toBe('true')
      expect(wrapper.findAll('.v-skeleton-loader').length).toBeGreaterThan(0)
      await expectNoAxeViolations(wrapper.element)
      wrapper.unmount()
    },
  )

  it('draws a card for each summary field on a detail page', () => {
    expect(mountOutline('detail').findAll('.loading-outline__cards > .v-skeleton-loader')).toHaveLength(8)
  })
})
