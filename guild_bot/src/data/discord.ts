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

// The bot's only database access: it reads the Discord settings and the website's users, and
// writes nothing. The backend owns both collections and their indexes.

import mongoose from 'mongoose'

const configSchema = new mongoose.Schema(
  {
    guild_id: String,
    admin_channel_id: String,
    user_role_id: String,
  },
  { autoIndex: false },
)
const ConfigModel = mongoose.model('configs', configSchema)

const userSchema = new mongoose.Schema({ id: String }, { autoIndex: false })
const UserModel = mongoose.model('ebgsUsers', userSchema)

/** The bot's settings from the configs document. */
export interface DiscordSettings {
  guildId: string
  adminChannelId: string
  /** The role given to members who join; null to give none */
  userRoleId: string | null
}

/** The Discord settings, or null when the guild or the admin channel isn't set. */
export async function getDiscordSettings(): Promise<DiscordSettings | null> {
  const settings = await ConfigModel.findOne({}).lean()
  if (!settings?.guild_id || !settings.admin_channel_id) return null
  return {
    guildId: settings.guild_id,
    adminChannelId: settings.admin_channel_id,
    // An empty role id, like a missing one, means no role
    userRoleId: settings.user_role_id === '' ? null : (settings.user_role_id ?? null),
  }
}

/** Whether a Discord user has signed up on the website. */
export async function isRegisteredUser(discordId: string): Promise<boolean> {
  return (await UserModel.exists({ id: discordId })) !== null
}
