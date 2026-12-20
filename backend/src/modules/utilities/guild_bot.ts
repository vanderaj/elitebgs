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

import { reportError } from '../../bugsnag.ts'
import { config } from '../../config.ts'

/**
 * Tell guild_bot about a new member (by Discord user id). A bot that is down or slow must not
 * block the login, so failures are reported, never thrown. Returns whether guild_bot accepted it.
 */
export async function notifyGuildBot(id: string): Promise<boolean> {
  try {
    const res = await fetch(`${config.guildBot.url ?? ''}/new-member`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.guildBot.secret ?? ''}` },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) {
      throw new Error(`guild_bot /new-member answered ${String(res.status)}`)
    }
    return true
  } catch (err) {
    reportError(err)
    return false
  }
}
