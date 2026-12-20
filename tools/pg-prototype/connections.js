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

// Connections for the prototype: the dev MongoDB (read through the backend's settings:
// MONGO_URL, MONGO_USER, MONGO_PASSWORD) and the prototype's PostgreSQL (pg.sh).

const fs = require('fs')
const path = require('path')
const { MongoClient } = require('mongodb')
const { Pool } = require('pg')

require('../../shared/load-env').loadEnv(__dirname)

function mongoClient() {
  for (const key of ['MONGO_URL']) {
    if (!process.env[key]) throw new Error(`${key} is not set (see .env.example)`)
  }
  const user = process.env.MONGO_USER
  return new MongoClient(process.env.MONGO_URL, {
    auth: user ? { username: user, password: process.env.MONGO_PASSWORD } : undefined
  })
}

function pgPool() {
  const password = fs.readFileSync(path.join(__dirname, '.secret', 'password'), 'utf8').trim()
  return new Pool({
    host: '127.0.0.1',
    port: Number(process.env.PGPROTO_PORT || 5433),
    user: 'elitebgs',
    database: 'elitebgs',
    password,
    max: 8
  })
}

module.exports = { mongoClient, pgPool }
