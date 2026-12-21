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

import type { ChartTheme } from './options.ts'

// Series colours: each is at least 3:1 against the page background and the surface of its theme
// (WCAG 1.4.11, graphics needed to understand the chart). frontend/src/components/charts/chartTheme.test.ts checks them.
// Colour is never the only cue: the legend, tooltips and the data tables name every series.
export const LIGHT_PALETTE = [
  '#1565C0',
  '#C43E00',
  '#2E7D32',
  '#AD1457',
  '#6A1B9A',
  '#00695C',
  '#795548',
  '#283593',
  '#9E5D00',
  '#455A64',
  '#558B2F',
  '#C62828',
]

export const DARK_PALETTE = [
  '#4FC3F7',
  '#FFB74D',
  '#81C784',
  '#F06292',
  '#BA68C8',
  '#4DB6AC',
  '#FFF176',
  '#E57373',
  '#90A4AE',
  '#AED581',
  '#9FA8DA',
  '#FF8A65',
]

export function chartTheme(dark: boolean, background: string): ChartTheme {
  return dark
    ? { text: '#FFFFFF', muted: 'rgba(255, 255, 255, 0.78)', grid: '#5A5A5A', background, palette: DARK_PALETTE }
    : { text: '#000000', muted: 'rgba(0, 0, 0, 0.72)', grid: '#C8C8C8', background, palette: LIGHT_PALETTE }
}
