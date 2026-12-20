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

import axe from 'axe-core'
import { expect } from 'vitest'

// Run axe-core on a mounted component. happy-dom does no layout, so colour contrast is left
// to the palette test (src/plugins/vuetify.test.ts) and the Playwright run (e2e/a11y.spec.ts).
export const expectNoAxeViolations = async (element: Element) => {
  if (!element.isConnected)
    throw new Error('Mount with attachTo: document.body: axe only checks elements in the document')
  const results = await axe.run(element, {
    rules: { 'color-contrast': { enabled: false } },
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
  })
  const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.html).join(', ')})`)
  expect(summary).toEqual([])
}
