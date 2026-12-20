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

'use strict'

const bugsnag = require('@bugsnag/js')
const bugsnagExpress = require('@bugsnag/plugin-express')

const processVars = require('./processVars')
const config = require('./config')
const useBugsnag = config.bugsnag.enabled

let bugsnagClient = {}

if (useBugsnag) {
  bugsnagClient = bugsnag.start({
    apiKey: config.bugsnag.apiKey,
    enabledReleaseStages: ['development', 'production'],
    plugins: [bugsnagExpress],
    // The Express plugin sends request headers with each report: keep session cookies and
    // bearer secrets out of them (Bugsnag redacts only "password" by default)
    redactedKeys: ['password', /^cookie$/i, /^set-cookie$/i, /^authorization$/i, /secret/i, /token/i],
    appVersion: processVars.version,
  })
}

function bugsnagCaller(err, metaData, logToConsole = true) {
  if (useBugsnag) {
    bugsnagClient.notify(err, (event) => {
      event.addMetadata('Custom', metaData)
    })
  }
  if (logToConsole) {
    console.log(err)
  }
}

let bugsnagWrapper = {
  bugsnagCaller,
  bugsnagClient,
}

module.exports = bugsnagWrapper
