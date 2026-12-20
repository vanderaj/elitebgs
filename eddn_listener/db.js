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

let mongoose = require('mongoose')
// Pass query fields that aren't in the schema through to MongoDB instead of silently
// dropping them (the default since Mongoose 7; set explicitly so it can't change under us).
mongoose.set('strictQuery', false)
// Pass the session of mongoose.connection.transaction() to every query inside its
// callback automatically, so the listener's master and history writes commit together.
mongoose.set('transactionAsyncLocalStorage', true)

const bugsnagCaller = require('./bugsnag').bugsnagCaller
const config = require('./config')
let elite_bgs_url = config.mongo.url
// Never log credentials embedded in the connection string
const safe_url = elite_bgs_url.replace(/\/\/[^@/]+@/, '//***@')
let elite_bgs_db_user = config.mongo.user
let elite_bgs_db_pwd = config.mongo.password

let options = {
  user: elite_bgs_db_user,
  pass: elite_bgs_db_pwd,
}

mongoose.connect(elite_bgs_url, options).catch((err) => {
  bugsnagCaller(err)
})

mongoose.connection.on('connected', () => {
  console.log(`Connected to ${safe_url}`)
})

mongoose.connection.on('error', (err) => {
  bugsnagCaller(err)
  console.log(`Mongoose error ${err}`)
})

mongoose.connection.on('disconnected', () => {
  console.log('Mongoose connection disconnected')
})

process.on('SIGINT', async () => {
  await mongoose.connection.close()
  console.log(`Connection to ${safe_url} closed via app termination`)
  process.exit(0)
})
