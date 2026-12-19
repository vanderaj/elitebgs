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
import { formattedFaction, titlify } from '@/store/helpers'

const state = {
  factions: [],
  selectedFaction: {}
}
const getters = {
  friendlyFactions(state) {
    return state.factions.map((faction) => {
      return {
        ...faction,
        government: titlify(faction.government),
        allegiance: titlify(faction.allegiance)
      }
    })
  },
  friendlyFaction(state, getters) {
    return formattedFaction(state.selectedFaction, getters)
  }
}
const mutations = {
  setFactions(state, factions) {
    state.factions = factions
  },
  setSelectedFaction(state, faction) {
    state.selectedFaction = faction
  }
}
const actions = {
  async fetchFactions(context, { page, beginsWith }) {
    let response = await axios.get('/api/ebgs/v5/factions', { params: { page, minimal: true, beginsWith } })
    return response.data
  },
  async fetchFactionByEddbId(context, { eddbId }) {
    let response = await axios.get('/api/ebgs/v5/factions', { params: { eddbId, minimal: true } })
    return response.data
  },
  async fetchFactionWithHistoryById(context, { id, timeMin, timeMax }) {
    let response = await axios.get('/api/ebgs/v5/factions', {
      params: {
        id,
        timeMin,
        timeMax,
        systemDetails: true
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
