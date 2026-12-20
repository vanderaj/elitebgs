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

const { Client, Events, GatewayIntentBits } = require('discord.js')
const bugsnagCaller = require('./bugsnag').bugsnagCaller
const configModel = require('./models/configs')
const usersModel = require('./models/ebgs_users')

// GuildMembers is a privileged intent: enable "Server Members Intent" for the bot in the
// Discord Developer Portal, or guildMemberAdd never fires.
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  // Never ping anyone from text the bot posts, whatever it contains
  allowedMentions: { parse: [] },
})

/** The Discord settings from the configs document, or null when they aren't set. */
async function getSettings() {
  const settings = await configModel.findOne({}).lean()
  if (!settings?.guild_id || !settings?.admin_channel_id) return null
  return settings
}

/**
 * Post a message to the admin channel.
 *
 * @param {string} text
 * @returns {Promise<boolean>} false when the Discord settings aren't configured
 */
async function announce(text) {
  const settings = await getSettings()
  if (!settings) {
    console.log('guild_id or admin_channel_id is not set in the configs document; not announcing')
    return false
  }
  const channel = await client.channels.fetch(settings.admin_channel_id)
  if (!channel?.isTextBased() || channel.guildId !== settings.guild_id) {
    throw new Error('admin_channel_id is not a text channel in the guild guild_id names')
  }
  await channel.send({ content: text, allowedMentions: { parse: [] } })
  return true
}

/** Give a member who joins the Elite BGS guild the user role, and tell the admins. */
async function onGuildMemberAdd(member) {
  const settings = await getSettings()
  // The bot may be in other guilds too: act only in ours
  if (!settings || member.guild.id !== settings.guild_id) return
  if (settings.user_role_id) await member.roles.add(settings.user_role_id)
  const registered = await usersModel.exists({ id: member.id })
  await announce(`${registered ? 'Registered' : 'Unregistered'} user ${member.id} has joined`)
}

client.once(Events.ClientReady, (ready) => {
  console.log(`Elite BGS Bot ready as ${ready.user.tag}`)
})

client.on(Events.GuildMemberAdd, (member) => {
  onGuildMemberAdd(member).catch((err) => bugsnagCaller(err))
})

client.on(Events.Error, (err) => {
  bugsnagCaller(err)
})

module.exports = { client, announce, onGuildMemberAdd }
