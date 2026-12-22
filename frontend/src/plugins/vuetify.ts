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

import '@fontsource/roboto/300.css'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import '@fontsource/roboto/700.css'
import 'vuetify/styles'
import { createVuetify, type ThemeDefinition } from 'vuetify'
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg'
import colors from 'vuetify/util/colors'
import { initialTheme } from '@/stores/theme'

// WCAG 2.2 AA in both themes (see the accessibility skill). Vuetify uses each colour both as
// a fill with its on- colour as text, and as a text colour on surface and background (text
// and outlined variants, links), so each must reach 4.5:1 both ways. vuetify.test.ts checks
// every pair. The light theme uses darker shades of the old site's colours, with white text;
// the dark theme keeps the bright ones, with black text. Background and surface are Vuetify's.
const WHITE = '#FFFFFF'
const BLACK = '#000000'

export const lightTheme = {
  dark: false,
  colors: {
    background: WHITE,
    surface: WHITE,
    'on-background': BLACK,
    'on-surface': BLACK,
    primary: colors.deepOrange.darken4, // #BF360C, was #FF5722 (3.2:1 with white)
    'primary-darken-1': '#8C2A0A',
    secondary: colors.lightBlue.darken4, // #01579B, was #03A9F4 (2.6:1 as text on white)
    'secondary-darken-1': '#0D3C61',
    accent: '#B84A00', // dark orange: orange.darken4 is only 3.8:1 on white
    error: colors.red.darken3,
    info: colors.indigo.darken1,
    success: colors.green.darken3,
    warning: '#8A5300', // dark amber: yellow can't be text on white
    // The top bar is the page's own colour, set off by a border: the orange is kept for the
    // logo, the current page's mark and buttons
    toolbar: WHITE,
    // Fill only: the cookie notice, dark on the light page
    notice: colors.grey.darken4,
    // State chips by category (utils/stateCategories.ts), drawn as tonal chips: text in the
    // colour on a 12% tint of it, so each needs a margin over 4.5:1 on white
    'state-conflict': colors.red.darken4,
    'state-influence': colors.purple.darken2,
    'state-economic': colors.green.darken4,
    'state-security': colors.blue.darken4,
    'state-events': colors.brown.darken1,
    'state-other': colors.blueGrey.darken2,
    'on-primary': WHITE,
    'on-primary-darken-1': WHITE,
    'on-secondary': WHITE,
    'on-secondary-darken-1': WHITE,
    'on-accent': WHITE,
    'on-error': WHITE,
    'on-info': WHITE,
    'on-success': WHITE,
    'on-warning': WHITE,
    'on-toolbar': BLACK,
    'on-notice': WHITE,
    'on-state-conflict': WHITE,
    'on-state-influence': WHITE,
    'on-state-economic': WHITE,
    'on-state-security': WHITE,
    'on-state-events': WHITE,
    'on-state-other': WHITE,
  },
} satisfies ThemeDefinition

export const darkTheme = {
  dark: true,
  colors: {
    background: '#121212',
    surface: '#212121',
    'on-background': WHITE,
    'on-surface': WHITE,
    primary: colors.deepOrange.base,
    'primary-darken-1': colors.deepOrange.darken1,
    secondary: colors.lightBlue.base,
    'secondary-darken-1': colors.lightBlue.darken1,
    accent: colors.orange.base,
    error: colors.red.lighten1,
    info: colors.indigo.accent1,
    success: colors.green.lighten1,
    warning: colors.yellow.base,
    toolbar: colors.grey.darken4,
    notice: colors.grey.lighten2,
    'state-conflict': colors.red.lighten3,
    'state-influence': colors.purple.lighten3,
    'state-economic': colors.green.lighten2,
    'state-security': colors.blue.lighten2,
    'state-events': colors.amber.base,
    'state-other': colors.blueGrey.lighten3,
    'on-primary': BLACK,
    'on-primary-darken-1': BLACK,
    'on-secondary': BLACK,
    'on-secondary-darken-1': BLACK,
    'on-accent': BLACK,
    'on-error': BLACK,
    'on-info': BLACK,
    'on-success': BLACK,
    'on-warning': BLACK,
    'on-toolbar': WHITE,
    'on-notice': BLACK,
    'on-state-conflict': BLACK,
    'on-state-influence': BLACK,
    'on-state-economic': BLACK,
    'on-state-security': BLACK,
    'on-state-events': BLACK,
    'on-state-other': BLACK,
  },
} satisfies ThemeDefinition

export const vuetify = createVuetify({
  theme: {
    defaultTheme: initialTheme(),
    themes: { light: lightTheme, dark: darkTheme },
  },
  // SVG icons from @mdi/js: only the icons in use end up in the bundle
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
})
