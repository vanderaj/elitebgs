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
import { formatTime } from '@/store/helpers'

const state = {
  ticks: [],
  currentTick: {}
}
const mutations = {
  setTicks(state, ticks) {
    state.ticks = ticks
  },
  setCurrentTick(state, currentTick) {
    state.currentTick = currentTick
  }
}
const actions = {
  async fetchCurrentTick({ commit }) {
    let response = await axios.get('/api/ebgs/v5/ticks')
    commit('setCurrentTick', formatTime(response.data[0]))
    return response.data
  },
  async fetchTicks({ commit }, { timeMin, timeMax }) {
    let response = await axios.get('/api/ebgs/v5/ticks', { params: { timeMin, timeMax } })
    commit('setTicks', response.data.map(formatTime))
    return response.data
  }
}

export default {
  state,
  mutations,
  actions
}
