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

// Login sessions (stored by connect-mongo) and the database's health.

import lodash from 'lodash'
import mongoose from 'mongoose'

/** End every session signed in as this Discord user, on every device. */
export async function endSessionsOf(discordId: string): Promise<void> {
  // A session's data is a JSON string with passport.user set to the Discord id
  const id = JSON.stringify(discordId)
  await mongoose.connection
    .collection('sessions')
    .deleteMany({ session: { $regex: `"passport":\\{"user":${lodash.escapeRegExp(id)}\\}` } })
}

/** The database client, for the session store. */
export function sessionStoreClient(): ReturnType<typeof mongoose.connection.getClient> {
  return mongoose.connection.getClient()
}

/** Whether the database answers a ping within two seconds. */
export async function databaseIsUp(): Promise<boolean> {
  const db = mongoose.connection.db
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected || !db) return false
  try {
    await Promise.race([
      db.admin().ping(),
      new Promise((_resolve, reject) => {
        setTimeout(() => {
          reject(new Error('timeout'))
        }, 2000).unref()
      }),
    ])
    return true
  } catch {
    return false
  }
}
