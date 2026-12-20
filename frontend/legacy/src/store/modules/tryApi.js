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

const state = {
  specDoc: null
}
const getters = {
  getPaths(state) {
    return state.specDoc ? Object.entries(state.specDoc.paths) : []
  },
  getDefinitions(state) {
    return state.specDoc ? Object.entries(state.specDoc.definitions) : []
  },
  getMethods: (state) => (path) => {
    return Object.keys(state.specDoc?.paths[path])
  }
}
const mutations = {
  setSpecDoc(state, specDoc) {
    state.specDoc = specDoc
  }
}
const actions = {
  async fetchSpecDoc({ commit }, { specLocation }) {
    let response = await axios.get(specLocation)
    let specDoc = response.data
    commit('setSpecDoc', specDoc)
    return specDoc
  },
  async fetchFromApiUrl(context, { url, method, data }) {
    let response = await axios({
      method,
      url,
      data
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
