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

const express = require('express')
const path = require('path')
const logger = require('morgan')
const { rateLimit } = require('express-rate-limit')
const config = require('./config')

const bugsnagClient = require('./server/bugsnag').bugsnagClient

const app = express()
const production = app.get('env') === 'production'

app.disable('x-powered-by')
app.set('trust proxy', config.trustProxy)
app.use(logger(production ? 'combined' : 'dev'))

let bugsnagClientMiddleware = {}

if (config.bugsnag.enabled) {
  bugsnagClientMiddleware = bugsnagClient.getPlugin('express')
  app.use(bugsnagClientMiddleware.requestHandler)
}

app.use(express.static(path.join(__dirname, 'dist')))

// Single-page app: every other path is a client-side route. Each one reads index.html from disk,
// so it is rate limited; the static assets above are not, as a page load fetches many of them.
const pageLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.pageRateLimit,
  standardHeaders: 'draft-8',
  legacyHeaders: false
})
app.use(pageLimiter, (req, res) => {
  res.status(200).sendFile(path.join(__dirname, 'dist', 'index.html'))
})

if (config.bugsnag.enabled) {
  app.use(bugsnagClientMiddleware.errorHandler)
}

// Express recognises an error handler by its four parameters
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err, req, res, next) => {
  if (!production) console.log(err)
  const status = err.status || 500
  // Only a generic message in production: no stack traces or internals
  res
    .status(status)
    .send(
      production
        ? { message: status === 404 ? 'Not Found' : 'Internal Server Error' }
        : { message: err.message, error: err }
    )
})

module.exports = app
