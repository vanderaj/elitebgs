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
import Vuex from 'vuex'

import themes from '@/store/modules/themes'
import auth from '@/store/modules/auth'
import ingameIds from '@/store/modules/ingameIds'
import systems from '@/store/modules/systems'
import factions from '@/store/modules/factions'
import stations from '@/store/modules/stations'
import ticks from '@/store/modules/ticks'
import tryApi from '@/store/modules/tryApi'
import users from '@/store/modules/users'
import admin from '@/store/modules/admin'

Vue.use(Vuex)

export default new Vuex.Store({
  modules: {
    admin,
    themes,
    auth,
    ingameIds,
    systems,
    factions,
    stations,
    ticks,
    tryApi,
    users
  }
})
