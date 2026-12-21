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

// Checking a message before anything is stored: its shape (the zod schemas), its software,
// and its timestamp. A failed check throws MessageRejected.

import semver from 'semver'

import type { ListenerData } from '../data/listener.ts'
import type { ListenerConfig } from '../data/records.ts'
import {
  dockMessageSchema,
  headerSchema,
  jumpMessageSchema,
  type DockMessage,
  type JumpMessage,
  type MessageHeader,
} from '../eddn/messages.ts'
import { nonBGSFactions } from '../non-bgs-factions.ts'
import { MessageRejected } from './rejections.ts'

const OLDEST_TIMESTAMP = new Date('2017-10-07T00:00:00Z')

export interface CheckOptions {
  readonly data: Pick<ListenerData, 'getListenerConfig'>
  readonly now: () => number
  /** A trusted source (the Spansh importer) skips the software checks, not the timestamp check */
  readonly trustedSource: boolean
}

function orDefault(value: string | undefined, fallback: string): string {
  return value === undefined || value === '' ? fallback : value
}

/** Check an FSDJump, Location or CarrierJump message, and fill in its defaults. */
export async function checkJumpMessage(raw: unknown, rawHeader: unknown, options: CheckOptions): Promise<JumpMessage> {
  const parsed = jumpMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  const message: JumpMessage = {
    ...parsed.data,
    SystemFaction: {
      Name: parsed.data.SystemFaction.Name,
      FactionState: orDefault(parsed.data.SystemFaction.FactionState, 'None'),
    },
    Population: parsed.data.Population ?? 0,
    Conflicts: parsed.data.Conflicts ?? [],
  }
  await checkSoftwareAndTimestamp(message.timestamp, header.data, options)
  return message
}

/** Check a Docked (or docked Location) message, and fill in its defaults. */
export async function checkDockMessage(raw: unknown, rawHeader: unknown, options: CheckOptions): Promise<DockMessage> {
  const parsed = dockMessageSchema.safeParse(raw)
  const header = headerSchema.safeParse(rawHeader)
  if (!parsed.success || !header.success) throw new MessageRejected('invalid-message', 'Message is not valid')
  const input = parsed.data
  if (input.StationType === 'FleetCarrier') throw new MessageRejected('fleet-carrier', 'Message from Fleet Carrier')
  if (input.StationType === 'MegaShip') throw new MessageRejected('megaship', 'Message from Mega Ship')
  const ownerLower = input.StationFaction.Name.toLowerCase()
  if (nonBGSFactions.some((name) => name.toLowerCase() === ownerLower)) {
    throw new MessageRejected('non-bgs-faction-station', 'Station owned by Non BGS Faction')
  }
  const message: DockMessage = {
    ...input,
    StationFaction: {
      Name: input.StationFaction.Name,
      FactionState: orDefault(input.StationFaction.FactionState, 'None'),
    },
    StationAllegiance: orDefault(input.StationAllegiance, 'Independent'),
  }
  await checkSoftwareAndTimestamp(message.timestamp, header.data, options)
  return message
}

/**
 * Reject blacklisted software, versions below the configured minimum, software not on the
 * whitelist, and timestamps before 2017-10-07 or further in the future than time_offset allows.
 */
async function checkSoftwareAndTimestamp(
  timestamp: string,
  header: MessageHeader,
  options: CheckOptions,
): Promise<void> {
  const config = await options.data.getListenerConfig()
  if (options.trustedSource) {
    checkTimestamp(timestamp, config, options.now)
    return
  }
  const matches = (patterns: readonly string[]): boolean =>
    patterns.some((pattern) => new RegExp(pattern, 'i').test(header.softwareName))
  if (matches(config.blacklisted_software)) {
    throw new MessageRejected('blacklisted-software', `Message from blacklisted software ${header.softwareName}`)
  }
  // Minimum versions name the software exactly (case-insensitive); names such as
  // "E:D Market Connector [Windows]" are not regular expressions.
  const minimum = config.version_software.find(
    (software) => software.name.toLowerCase() === header.softwareName.toLowerCase(),
  )
  if (minimum) {
    const version = semver.coerce(header.softwareVersion)
    if (version === null) {
      throw new MessageRejected(
        'unparseable-software-version',
        `Message from unparseable version ${header.softwareVersion} software ${header.softwareName}`,
      )
    }
    const required = semver.coerce(minimum.version)
    if (required === null) throw new Error(`The minimum version for ${minimum.name} is not a version`)
    if (semver.lt(version, required)) {
      throw new MessageRejected(
        'old-software-version',
        `Message from old version ${header.softwareVersion} software ${header.softwareName}`,
      )
    }
  }
  if (!matches(config.whitelisted_software)) {
    throw new MessageRejected(
      'not-whitelisted-software',
      `Message not from whitelisted software ${header.softwareName}`,
    )
  }
  checkTimestamp(timestamp, config, options.now)
}

function checkTimestamp(timestamp: string, config: ListenerConfig, now: () => number): void {
  const messageTime = new Date(timestamp)
  const latest = new Date(now() + config.time_offset)
  if (messageTime < OLDEST_TIMESTAMP || messageTime > latest) {
    throw new MessageRejected('timestamp-out-of-range', 'Message timestamp too old or in the future')
  }
}
