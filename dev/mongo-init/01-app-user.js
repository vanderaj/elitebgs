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

// Runs once, by mongosh, when the MongoDB container initialises an empty data volume.
// Creates the least-privilege application user and the single configs document.

/* global db, process */

const appDb = db.getSiblingDB('elite_bgs')

if (!appDb.getUser(process.env.MONGO_APP_USER)) {
  appDb.createUser({
    user: process.env.MONGO_APP_USER,
    pwd: process.env.MONGO_APP_PASSWORD,
    roles: [
      { role: 'readWrite', db: 'elite_bgs' },
      // Throwaway databases used by the automated tests
      { role: 'readWrite', db: 'elite_bgs_test' },
      { role: 'readWrite', db: 'elite_bgs_test_listener' },
      { role: 'readWrite', db: 'elite_bgs_test_tick' },
      { role: 'readWrite', db: 'elite_bgs_test_guild' },
      { role: 'readWrite', db: 'elite_bgs_fixtures' }
    ]
  })
}

// See CONTRIBUTING.md for the meaning of each field.
appDb.configs.updateOne(
  {},
  {
    $setOnInsert: {
      time_offset: 60000,
      guild_id: '',
      admin_channel_id: '',
      user_role_id: '',
      blacklisted_software: [],
      // Minimum version per tool: the release that was current on 2026-06-20 (six months
      // before the list was computed, 2026-12-20, from a 30-minute EDDN sample and each
      // tool's GitHub releases). Names must match softwareName exactly (case-insensitive).
      // Tools not listed are accepted at any version.
      version_software: [
        { name: 'E:D Market Connector [Windows]', version: '6.1.2' },
        { name: 'E:D Market Connector [Linux]', version: '6.1.2' },
        { name: 'EDDiscovery', version: '19.1.6' },
        { name: 'EDDI', version: '5.0.2' },
        { name: 'EDO Materials Helper', version: '3.11.1' },
        { name: 'EDDLite', version: '3.3.0' }
      ],
      // The listener rejects everything when this list is empty; '.*' allows every tool.
      whitelisted_software: ['.*']
    }
  },
  { upsert: true }
)
