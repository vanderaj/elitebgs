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

import { Client, Events, GatewayIntentBits } from 'discord.js'

import { InFlight } from '@elitebgs/service'

import { reportError } from './bugsnag.ts'
import { logger } from './log.ts'
import { getDiscordSettings, isRegisteredUser } from './data/discord.ts'

// GuildMembers is a privileged intent: enable "Server Members Intent" for the bot in the
// Discord Developer Portal, or guildMemberAdd never fires.
export const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  // Never ping anyone from text the bot posts, whatever it contains
  allowedMentions: { parse: [] },
})

/** The parts of a discord.js GuildMember that onGuildMemberAdd uses. */
export interface JoiningMember {
  readonly id: string
  readonly guild: { readonly id: string }
  readonly roles: { add(role: string): Promise<unknown> }
}

/**
 * Post a message to the admin channel.
 *
 * @returns false when the Discord settings aren't configured
 */
export async function announce(text: string): Promise<boolean> {
  const settings = await getDiscordSettings()
  if (!settings) {
    logger.warn('guild_id or admin_channel_id is not set in the configs row; not announcing')
    return false
  }
  const channel = await client.channels.fetch(settings.adminChannelId)
  if (!channel?.isTextBased() || !('guildId' in channel) || channel.guildId !== settings.guildId) {
    throw new Error('admin_channel_id is not a text channel in the guild guild_id names')
  }
  await channel.send({ content: text, allowedMentions: { parse: [] } })
  return true
}

/** Give a member who joins the Elite BGS guild the user role, and tell the admins. */
export async function onGuildMemberAdd(member: JoiningMember): Promise<void> {
  const settings = await getDiscordSettings()
  // The bot may be in other guilds too: act only in ours
  if (member.guild.id !== settings?.guildId) return
  if (settings.userRoleId) await member.roles.add(settings.userRoleId)
  const registered = await isRegisteredUser(member.id)
  await announce(`${registered ? 'Registered' : 'Unregistered'} user ${member.id} has joined`)
}

client.once(Events.ClientReady, (ready) => {
  logger.info(`Elite BGS Bot ready as ${ready.user.tag}`)
})

/** Join events being handled, so a shutdown can let them finish. */
const handling = new InFlight()
let accepting = true

client.on(Events.GuildMemberAdd, (member) => {
  if (!accepting) return
  handling.run(onGuildMemberAdd(member)).catch((err: unknown) => {
    reportError(err)
  })
})

client.on(Events.Error, (err) => {
  reportError(err)
})

/**
 * Stop handling new events, let those in progress finish (they may still post to Discord),
 * then log out.
 */
export async function stopClient(): Promise<void> {
  accepting = false
  await handling.drained()
  await client.destroy()
}
