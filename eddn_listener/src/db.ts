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

import mongoose from 'mongoose'

import { reportError } from './bugsnag.ts'
import { config } from './config.ts'

// Pass query fields that aren't in the schema through to MongoDB instead of silently
// dropping them (the default since Mongoose 7; set explicitly so it can't change under us).
mongoose.set('strictQuery', false)
// Pass the session of mongoose.connection.transaction() to every query inside its
// callback automatically, so the listener's master and history writes commit together.
mongoose.set('transactionAsyncLocalStorage', true)

// Never log credentials embedded in the connection string
const safeUrl = config.mongo.url.replace(/\/\/[^@/]+@/, '//***@')

/**
 * Connect to MongoDB. Mongoose queues queries until the connection is up, so callers needn't
 * wait; a failed connection is reported, not thrown.
 */
export async function connectDb(): Promise<void> {
  mongoose.connection.on('connected', () => {
    console.log(`Connected to ${safeUrl}`)
  })
  mongoose.connection.on('error', (err: unknown) => {
    reportError(err)
    console.log(`Mongoose error ${String(err)}`)
  })
  mongoose.connection.on('disconnected', () => {
    console.log('Mongoose connection disconnected')
  })
  process.on('SIGINT', () => {
    void closeDb().then(() => {
      console.log(`Connection to ${safeUrl} closed via app termination`)
      process.exit(0)
    })
  })
  try {
    await mongoose.connect(config.mongo.url, {
      ...(config.mongo.user === undefined ? {} : { user: config.mongo.user }),
      ...(config.mongo.password === undefined ? {} : { pass: config.mongo.password }),
    })
  } catch (err) {
    reportError(err)
  }
}

/** The name of the connected database, or undefined before connecting. */
export function connectedDbName(): string | undefined {
  return mongoose.connection.db?.databaseName
}

export async function closeDb(): Promise<void> {
  await mongoose.connection.close()
}
