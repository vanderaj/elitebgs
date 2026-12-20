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

// The old site's palette: Elite orange on both themes, the toolbar dark in the dark theme.
// White text needs 4.5:1 contrast (WCAG AA): the light toolbar uses the darkest deep orange
// (5.6:1; the old #FF5722 was 3.2:1), and light blue takes black text.
const palette = {
  primary: colors.deepOrange.base,
  secondary: colors.lightBlue.base,
  accent: colors.orange.base,
  error: colors.red.base,
  warning: colors.yellow.base,
  info: colors.indigo.base,
  success: colors.green.base,
  'on-secondary': '#000000'
}

export const lightTheme: ThemeDefinition = { dark: false, colors: { ...palette, toolbar: colors.deepOrange.darken4 } }
export const darkTheme: ThemeDefinition = { dark: true, colors: { ...palette, toolbar: colors.grey.darken4 } }

export const vuetify = createVuetify({
  theme: {
    defaultTheme: initialTheme(),
    themes: { light: lightTheme, dark: darkTheme }
  },
  // SVG icons from @mdi/js: only the icons in use end up in the bundle
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } }
})
