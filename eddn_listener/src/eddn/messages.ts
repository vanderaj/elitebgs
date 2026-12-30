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

// The EDDN messages the listener reads (journal FSDJump, Location, CarrierJump and Docked,
// approachsettlement's ApproachSettlement, fsssignaldiscovered's FSSSignalDiscovered and
// commodity/3 markets, outfitting/2 and /3, shipyard/2), as zod schemas. Messages come from the network: nothing is used before it passes these.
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

// PowerPlay fields (FSDJump, Location and CarrierJump). An unusable value is dropped (catch)
// rather than turning the whole message away: the BGS data in it is still good.
const powerName = z.string().min(1).max(100)
const count = z.number().int().nonnegative().max(2_000_000_000)
const powerplayFields = {
  ControllingPower: powerName.optional().catch(undefined),
  Powers: z.array(powerName).max(30).optional().catch(undefined),
  PowerplayState: z.string().min(1).max(50).optional().catch(undefined),
  PowerplayStateControlProgress: z.number().optional().catch(undefined),
  PowerplayStateReinforcement: count.optional().catch(undefined),
  PowerplayStateUndermining: count.optional().catch(undefined),
  PowerplayConflictProgress: z
    .array(z.object({ Power: powerName, ConflictProgress: z.number().nonnegative() }))
    .max(30)
    .optional()
    .catch(undefined),
}

/** FSDJump, Location and CarrierJump: a system and its factions. */
export const jumpMessageSchema = z.object({
  event: text,
  timestamp,
  StarSystem: text,
  SystemAddress: nonZero,
  StarPos: starPos,
  SystemFaction: z.object({ Name: z.string(), FactionState: z.string().optional() }),
  SystemSecurity: text,
  // Empty in some jumps into colonies and other systems with factions: filled in from the
  // controlling faction by the check
  SystemAllegiance: z.string().optional(),
  SystemEconomy: text,
  SystemSecondEconomy: z.string().optional(),
  SystemGovernment: text,
  Population: z.number().optional(),
  Factions: z.array(factionSchema),
  Conflicts: z.array(conflictSchema).optional(),
  ...powerplayFields,
})
export type JumpMessageInput = z.infer<typeof jumpMessageSchema>

/** A jump message with the listener's defaults filled in. */
export interface JumpMessage extends Omit<
  JumpMessageInput,
  'SystemFaction' | 'SystemAllegiance' | 'Population' | 'Conflicts'
> {
  SystemFaction: { Name: string; FactionState: string }
  SystemAllegiance: string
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

/**
 * ApproachSettlement (its own EDDN schema, approachsettlement/1): a surface settlement or
 * port seen on approach. It names the owner, government, economies and services like Docked,
 * but has no station type and no distance from the star. Guardian and other ancient sites
 * have no market or owner, so those fields being required turns them away.
 */
export const approachSettlementSchema = z.object({
  event: z.literal('ApproachSettlement'),
  timestamp,
  StarSystem: text,
  SystemAddress: z.number(),
  StarPos: starPos,
  MarketID: nonZero,
  Name: text,
  StationFaction: z.object({ Name: z.string(), FactionState: z.string().optional() }),
  StationGovernment: text,
  StationAllegiance: z.string().optional(),
  StationEconomy: text,
  StationEconomies: z.array(z.object({ Name: z.string(), Proportion: z.number() })),
  StationServices: z.array(z.string()),
})

export type ApproachSettlementInput = z.infer<typeof approachSettlementSchema>

/**
 * What the station handler reads, from a Docked or an ApproachSettlement message. The type
 * and distance are null when the message doesn't say (ApproachSettlement): stored values are
 * kept, and a new station has none until someone docks there.
 */
export interface StationMessage {
  timestamp: string
  StarSystem: string
  SystemAddress: number
  MarketID: number
  StationName: string
  StationType: string | null
  DistFromStarLS: number | null
  StationFaction: { Name: string; FactionState: string }
  StationGovernment: string
  StationAllegiance: string
  StationEconomy: string
  StationEconomies: { Name: string; Proportion: number }[]
  StationServices: string[]
}

/**
 * An FSSSignalDiscovered message (schema fsssignaldiscovered/1): signals found in a system,
 * reported as they come within range. Only installations are kept; the rest (fleet carriers,
 * stations, resource sites, combat zones) is checked loosely and ignored.
 */
export const signalMessageSchema = z.object({
  event: z.literal('FSSSignalDiscovered'),
  timestamp,
  StarSystem: text,
  SystemAddress: z.number(),
  signals: z
    .array(
      z.object({
        timestamp,
        SignalName: z.string().max(200),
        SignalType: z.string().optional(),
      }),
    )
    .max(1000),
})
export type SignalMessage = z.infer<typeof signalMessageSchema>

// Whole numbers that fit the integer columns they are stored in
const int4 = z
  .number()
  .int()
  .min(0)
  .max(2 ** 31 - 1)
// 0 to 3, or "" for a commodity the market trades only for now (stored as null)
const bracket = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal('')])

/** A commodity/3 message: a station's market (field names as in the Companion API). */
export const marketMessageSchema = z.object({
  systemName: text,
  stationName: text,
  stationType: z.string().optional(),
  carrierDockingAccess: z.string().optional(),
  marketId: z.number().int().positive(),
  timestamp,
  commodities: z
    .array(
      z.object({
        name: text.max(100),
        meanPrice: int4,
        buyPrice: int4,
        stock: int4,
        stockBracket: bracket,
        sellPrice: int4,
        demand: int4,
        demandBracket: bracket,
        statusFlags: z.array(z.string().max(50)).max(10).optional(),
      }),
    )
    .max(1000),
  prohibited: z.array(z.string().max(100)).max(1000).optional(),
})
export type MarketMessage = z.infer<typeof marketMessageSchema>

/**
 * An outfitting/2 or outfitting/3 message: the modules a station sells. outfitting/2 lists
 * their symbols; outfitting/3 lists objects with the module's id and price, in credits or
 * (pre-engineered modules) merc coins.
 */
export const outfittingMessageSchema = z.object({
  systemName: text,
  stationName: text,
  marketId: z.number().int().positive(),
  timestamp,
  modules: z
    .array(
      z.union([
        text.max(100),
        z.object({
          id: z.number().int(),
          Name: text.max(100),
          BuyPrice: z.number().int().min(0),
          BuyMercCoinsPrice: z.number().int().min(0),
        }),
      ]),
    )
    .max(3000),
})
export type OutfittingMessage = z.infer<typeof outfittingMessageSchema>

/** A shipyard/2 message: the ships a station sells, by symbol. */
export const shipyardMessageSchema = z.object({
  systemName: text,
  stationName: text,
  marketId: z.number().int().positive(),
  timestamp,
  ships: z.array(text.max(100)).max(200),
})
export type ShipyardMessage = z.infer<typeof shipyardMessageSchema>
