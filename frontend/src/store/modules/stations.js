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
import _isEmpty from 'lodash/isEmpty'

const state = {
  stations: [],
  selectedStation: {}
}
const getters = {
  friendlyStations(state, getters) {
    return state.stations.map((station) => {
      return {
        ...station,
        government: getters.government(station.government),
        allegiance: getters.superpower(station.allegiance),
        type: getters.station(station.type),
        economy: getters.economy(station.economy),
        state: getters.state(station.state)
      }
    })
  },
  friendlyStation(state, getters) {
    let station = state.selectedStation
    return _isEmpty(station)
      ? {}
      : {
          ...station,
          government: getters.government(station.government),
          allegiance: getters.superpower(station.allegiance),
          type: getters.station(station.type),
          economy: getters.economy(station.economy),
          state: getters.state(station.state)
        }
  }
}
const mutations = {
  setStations(state, stations) {
    state.stations = stations
  },
  setSelectedStation(state, station) {
    state.selectedStation = station
  }
}
const actions = {
  async fetchStations(context, { page, beginsWith }) {
    let response = await axios.get('/api/ebgs/v5/stations', { params: { page, minimal: true, beginsWith } })
    return response.data
  },
  async fetchStationByEddbId(context, { eddbId }) {
    let response = await axios.get('/api/ebgs/v5/stations', { params: { eddbId, minimal: true } })
    return response.data
  },
  async fetchStationWithHistoryById(context, { id, timeMin, timeMax }) {
    let response = await axios.get('/api/ebgs/v5/stations', {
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
