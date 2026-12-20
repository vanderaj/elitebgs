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

import axios from 'axios'
import { getName } from '@/store/helpers'

const state = {
  allIds: {}
}
const getters = {
  economy: (state) => (economy) => getName(state, 'economy', economy),
  government: (state) => (government) => getName(state, 'government', government),
  happiness: (state) => (happiness) => getName(state, 'happiness', happiness),
  security: (state) => (security) => getName(state, 'security', security),
  state: (state) => (factionState) => getName(state, 'state', factionState),
  station: (state) => (station) => getName(state, 'station', station),
  superpower: (state) => (superpower) => getName(state, 'superpower', superpower)
}
const mutations = {
  setAllIds(state, allIds) {
    state.allIds = allIds
  }
}
const actions = {
  async fetchAllIds({ commit }) {
    let response = await axios.get('/api/ingameids/all')
    let allIds = response.data
    commit('setAllIds', allIds)
    return allIds
  }
}

export default {
  state,
  getters,
  mutations,
  actions
}
