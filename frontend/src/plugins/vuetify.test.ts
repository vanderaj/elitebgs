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
import { contrastRatio } from '@/utils/contrast'
import { darkTheme, lightTheme } from './vuetify'

// WCAG 2.2 AA: 4.5:1 for normal-size text
const TEXT = 4.5

/** `color` at `alpha` over `under`, both #rrggbb */
function tint(color: string, under: string, alpha: number): string {
  const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const over = parts(color)
  const base = parts(under)
  return `#${over
    .map((c, i) =>
      Math.round(c * alpha + base[i]! * (1 - alpha))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

describe.each([
  ['light', lightTheme],
  ['dark', darkTheme],
])('the %s theme', (_name, theme) => {
  const colors: Record<string, string> = theme.colors
  const roles = Object.keys(colors).filter((key) => !key.startsWith('on-') && key !== 'background' && key !== 'surface')

  it('defines an on- colour for every colour', () => {
    for (const role of [...roles, 'background', 'surface']) expect(colors, role).toHaveProperty(`on-${role}`)
  })

  it.each(roles)('%s: its on- colour is readable on it', (role) => {
    expect(contrastRatio(colors[role]!, colors[`on-${role}`]!)).toBeGreaterThanOrEqual(TEXT)
  })

  // The toolbar and the notice are only ever fills; every other colour is also used as text
  // (text and outlined variants, links)
  it.each(roles.filter((role) => role !== 'toolbar' && role !== 'notice'))(
    '%s: readable as text on surface and background',
    (role) => {
      expect(contrastRatio(colors[role]!, colors.surface!)).toBeGreaterThanOrEqual(TEXT)
      expect(contrastRatio(colors[role]!, colors.background!)).toBeGreaterThanOrEqual(TEXT)
    },
  )

  // Tonal chips (state categories): text in the colour on its own 12% tint over the surface
  it.each(roles.filter((role) => role.startsWith('state-')))('%s: readable on its tonal chip', (role) => {
    expect(contrastRatio(colors[role]!, tint(colors[role]!, colors.surface!, 0.12))).toBeGreaterThanOrEqual(TEXT)
  })

  it('body text is readable on surface and background', () => {
    expect(contrastRatio(colors['on-surface']!, colors.surface!)).toBeGreaterThanOrEqual(TEXT)
    expect(contrastRatio(colors['on-background']!, colors.background!)).toBeGreaterThanOrEqual(TEXT)
  })
})

describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5)
    expect(contrastRatio('#FF5722', '#FFFFFF')).toBeCloseTo(3.16, 2)
  })
})
