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

import Vue from 'vue'
import Vuetify from 'vuetify/lib'
import colors from 'vuetify/lib/util/colors'

Vue.use(Vuetify)

export default new Vuetify({
  theme: {
    themes: {
      light: {
        primary: colors.deepOrange.base,
        secondary: colors.lightBlue.base,
        accent: colors.orange.base,
        error: colors.red.base,
        warning: colors.yellow.base,
        info: colors.indigo.base,
        success: colors.green.base,
        toolbar: colors.deepOrange.base
      },
      dark: {
        primary: colors.deepOrange.base,
        secondary: colors.lightBlue.base,
        accent: colors.orange.base,
        error: colors.red.base,
        warning: colors.yellow.base,
        info: colors.indigo.base,
        success: colors.green.base,
        toolbar: colors.grey.darken4
      }
    },
    options: {
      customProperties: true
    }
  }
})
