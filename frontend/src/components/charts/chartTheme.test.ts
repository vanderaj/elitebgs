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

import { describe, expect, it } from 'vitest'
import { darkTheme, lightTheme } from '@/plugins/vuetify'
import { contrastRatio } from '@/utils/contrast'
import { DARK_PALETTE, LIGHT_PALETTE } from './chartTheme'

// WCAG 2.2 AA: 3:1 for graphics needed to understand content
const GRAPHICS = 3

describe.each([
  ['light', lightTheme, LIGHT_PALETTE],
  ['dark', darkTheme, DARK_PALETTE],
])('the %s chart palette', (_name, theme, palette) => {
  it.each(palette)('%s stands out from the background and the surface', (color) => {
    expect(contrastRatio(color, theme.colors.background)).toBeGreaterThanOrEqual(GRAPHICS)
    expect(contrastRatio(color, theme.colors.surface)).toBeGreaterThanOrEqual(GRAPHICS)
  })

  it('has no repeated colour', () => {
    expect(new Set(palette).size).toBe(palette.length)
  })
})
