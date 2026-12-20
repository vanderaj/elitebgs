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

// The EDDN journal messages the listener reads (FSDJump, Location, CarrierJump, Docked), as
// zod schemas. Messages come from the network: nothing is used before it passes these.
// Only the fields the listener reads are listed (others are dropped). A field the old
// checks required is required here, and an empty string counts as missing, as it did.

import { z } from 'zod'

const text = z.string().min(1)
// The listener has always treated 0 as missing for these
const nonZero = z.number().refine((n) => n !== 0)
const starPos = z.tuple([z.number(), z.number(), z.number()])
// An ISO 8601 time; one that doesn't parse would pass every time comparison
const timestamp = text.refine((value) => !Number.isNaN(Date.parse(value)))

/** The EDDN envelope header. */
export const headerSchema = z.object({
  softwareName: z.string(),
  softwareVersion: z.string(),
  gameversion: z.string().optional(),
})
export type MessageHeader = z.infer<typeof headerSchema>

const stateSchema = z.object({ State: z.string() })
const trendingStateSchema = z.object({ State: z.string(), Trend: z.number().optional() })

const factionSchema = z.object({
  Name: z.string(),
  FactionState: z.string(),
  Government: z.string().optional(),
  Allegiance: z.string().optional(),
  Influence: z.number().optional(),
  // Some clients leave it out; it is stored as "none" then, as when it is empty
  Happiness: z.string().optional(),
  ActiveStates: z.array(stateSchema).optional(),
  PendingStates: z.array(trendingStateSchema).optional(),
  RecoveringStates: z.array(trendingStateSchema).optional(),
})
export type MessageFaction = z.infer<typeof factionSchema>

const conflictSideSchema = z.object({ Name: z.string(), Stake: z.string(), WonDays: z.number() })
const conflictSchema = z.object({
  WarType: z.string(),
  Status: z.string(),
  Faction1: conflictSideSchema,
  Faction2: conflictSideSchema,
})
export type MessageConflict = z.infer<typeof conflictSchema>

/** FSDJump, Location and CarrierJump: a system and its factions. */
export const jumpMessageSchema = z.object({
  event: text,
  timestamp,
  StarSystem: text,
  SystemAddress: nonZero,
  StarPos: starPos,
  SystemFaction: z.object({ Name: z.string(), FactionState: z.string().optional() }),
  SystemSecurity: text,
  SystemAllegiance: text,
  SystemEconomy: text,
  SystemSecondEconomy: z.string().optional(),
  SystemGovernment: text,
  Population: z.number().optional(),
  Factions: z.array(factionSchema),
  Conflicts: z.array(conflictSchema).optional(),
})
export type JumpMessageInput = z.infer<typeof jumpMessageSchema>

/** A jump message with the listener's defaults filled in. */
export interface JumpMessage extends Omit<JumpMessageInput, 'SystemFaction' | 'Population' | 'Conflicts'> {
  SystemFaction: { Name: string; FactionState: string }
  Population: number
  Conflicts: MessageConflict[]
}

/** Docked, and Location when docked: a station. */
export const dockMessageSchema = z.object({
  event: text,
  timestamp,
  StarSystem: text,
  SystemAddress: z.number(),
  StarPos: starPos,
  MarketID: nonZero,
  StationName: text,
  StationType: text,
  DistFromStarLS: nonZero,
  StationFaction: z.object({ Name: z.string(), FactionState: z.string().optional() }),
  StationGovernment: text,
  StationAllegiance: z.string().optional(),
  StationEconomy: text,
  StationEconomies: z.array(z.object({ Name: z.string(), Proportion: z.number() })),
  StationServices: z.array(z.string()),
})
export type DockMessageInput = z.infer<typeof dockMessageSchema>

/** A dock message with the listener's defaults filled in. */
export interface DockMessage extends Omit<DockMessageInput, 'StationFaction' | 'StationAllegiance'> {
  StationFaction: { Name: string; FactionState: string }
  StationAllegiance: string
}
