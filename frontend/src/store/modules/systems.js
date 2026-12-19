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
import { formattedSystem } from '@/store/helpers'

const state = {
  systems: [],
  selectedSystem: {}
}
const getters = {
  friendlySystems(state, getters) {
    return state.systems.map((system) => {
      return {
        ...system,
        government: getters.government(system.government),
        allegiance: getters.superpower(system.allegiance),
        primary_economy: getters.economy(system.primary_economy),
        secondary_economy: system.secondary_economy ? getters.economy(system.secondary_economy) : '',
        state: getters.state(system.state)
      }
    })
  },
  friendlySystem(state, getters) {
    return formattedSystem(state.selectedSystem, getters)
  }
}
const mutations = {
  setSystems(state, systems) {
    state.systems = systems
  },
  setSelectedSystem(state, system) {
    state.selectedSystem = system
  }
}
const actions = {
  async fetchSystems(context, { page, beginsWith }) {
    let response = await axios.get('/api/ebgs/v5/systems', { params: { page, minimal: true, beginsWith } })
    return response.data
  },
  async fetchSystemByEddbId(context, { eddbId }) {
    let response = await axios.get('/api/ebgs/v5/systems', { params: { eddbId, minimal: true } })
    return response.data
  },
  async fetchSystemWithHistoryById(context, { id, timeMin, timeMax }) {
    let response = await axios.get('/api/ebgs/v5/systems', {
      params: {
        id,
        timeMin,
        timeMax,
        factionDetails: true,
        factionHistory: true
      }
    })
    return response.data
  }
}

export default {
  state,
  getters,
  mutations,
  actions
}
