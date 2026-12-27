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

// Squadron planning: which strategies apply to each faction a user's squadron supports or works
// against, in each of its systems. The strategies themselves (their words, urgency and per-state
// entries, and the tunable thresholds) are data, in src/strategies/bgs.json: this module only
// decides which situation each faction is in. Two levels:
//  - factionPlans: from one faction's record (fetched with systemDetails), its own influence,
//    states and conflicts in each system. One request per faction.
//  - lockPlans / rivalPlans: from one system's record (fetched with factionDetails), which other
//    factions are close enough in influence to start a conflict. One request per system, on demand.
// A supported faction is never given a harmful suggestion, here or as another faction's partner.

import type { Faction, FactionConflict, System, SystemConflict } from '@/api/client'
import {
  type Catalogue,
  type Fact,
  catalogue as defaultCatalogue,
  render,
  type Side,
  type Situation,
  type Strategy,
  type Suggestion,
  type Urgency,
  type Vars,
  fill,
} from '@/strategies/catalogue'
import { ethosesOf, likelyConflict } from '@/utils/ethos'
import { isNativeFaction } from '@/utils/native'
import { stateCategory } from '@/utils/stateCategories'
import { CONFLICT_GAP, CONFLICT_MIN, EXPANSION_AT, RETREAT_BELOW } from '@/utils/warnings'

export type { Side, Suggestion, Urgency } from '@/strategies/catalogue'

// The most factions on each list (as the backend checks): a primary and this many more supported
export const MAX_SUPPORTED = 10
export const MAX_ENEMIES = 10

export interface SystemPlan {
  systemId: string
  systemName: string
  influence: number
  controlling: boolean
  native: boolean
  /** State ids (active first, then pending ones not already active) */
  states: string[]
  suggestions: Suggestion[]
  /** The most urgent suggestion's urgency, for sorting and the panel title */
  urgency: Urgency
}

/** The user's two lists, by faction id */
export interface SquadronSides {
  supported: ReadonlySet<string>
  enemies: ReadonlySet<string>
}

/** The user's sides as sets, from the lists on their account */
export function sidesOf(supported: readonly { id: string }[], enemies: readonly { id: string }[]): SquadronSides {
  return { supported: new Set(supported.map((f) => f.id)), enemies: new Set(enemies.map((f) => f.id)) }
}

export interface PlanOptions {
  /** The catalogue to use (tests pass their own) */
  catalogue?: Catalogue
  /** A state key's display name ("civilunrest" → "Civil Unrest"); the page passes the game's names */
  stateName?: (state: string) => string
}

const URGENCY_ORDER: Readonly<Record<Urgency, number>> = { urgent: 0, soon: 1, routine: 2 }

function percent(influence: number): string {
  return `${(influence * 100).toFixed(1)}%`
}

function defaultStateName(state: string): string {
  return state.charAt(0).toUpperCase() + state.slice(1)
}

function sideOf(id: string | null | undefined, sides: SquadronSides): Side | undefined {
  if (!id) return undefined
  if (sides.supported.has(id)) return 'supported'
  if (sides.enemies.has(id)) return 'enemy'
  return undefined
}

/** What works in any system, shown once above a faction's systems */
export function generalAdvice(side: Side, government: string | undefined, options: PlanOptions = {}): Suggestion {
  const cat = options.catalogue ?? defaultCatalogue
  return render(cat.general[side], {}, ethosesOf(government).includes('criminal') ? new Set(['criminal']) : new Set())
}

// --- Per system, from a faction's own record

type Presence = NonNullable<Faction['faction_presence']>[number]

function stateIds(presence: Presence): string[] {
  const active = presence.active_states.map((s) => s.state)
  return [...active, ...presence.pending_states.map((s) => s.state).filter((s) => !active.includes(s))]
}

function opponentDays(presence: Presence, conflict: FactionConflict): number | undefined {
  const isOpponent = (side: SystemConflict['faction1']) =>
    side.faction_id
      ? side.faction_id === conflict.opponent_faction_id
      : side.name_lower === conflict.opponent_name_lower
  for (const c of presence.system_details?.conflicts ?? []) {
    if (isOpponent(c.faction1)) return c.faction1.days_won
    if (isOpponent(c.faction2)) return c.faction2.days_won
  }
  return undefined
}

function score(presence: Presence, conflict: FactionConflict): string {
  const theirs = opponentDays(presence, conflict)
  if (theirs !== undefined) return `days won ${conflict.days_won}–${theirs}`
  return `${conflict.days_won} ${conflict.days_won === 1 ? 'day' : 'days'} won`
}

/** One faction in one system, as the situations are decided from */
interface Context {
  cat: Catalogue
  faction: Faction
  presence: Presence
  side: Side
  sides: SquadronSides
  facts: Set<Fact>
  vars: Vars
  stateName: (state: string) => string
}

function situation<S extends Side>(ctx: Context, side: S, which: Situation<S>, more: Vars = {}, facts = ctx.facts) {
  const strategies = ctx.cat.situations[side] as Record<Situation<S>, Strategy>
  return render(strategies[which], { ...ctx.vars, ...more }, facts)
}

function conflictSuggestions(ctx: Context): Suggestion[] {
  return ctx.presence.conflicts
    .filter((c) => c.status === 'active' || c.status === 'pending')
    .map((conflict) => {
      const opponentSide = sideOf(conflict.opponent_faction_id, ctx.sides)
      const facts = new Set(ctx.facts)
      if (opponentSide === 'supported') facts.add('opponentSupported')
      if (opponentSide === 'enemy') facts.add('opponentEnemy')
      const kind = conflict.type === 'election' ? 'election' : 'war'
      const label =
        opponentSide === 'supported'
          ? `your faction ${conflict.opponent_name}`
          : opponentSide === 'enemy'
            ? `${conflict.opponent_name} (also on your enemy list)`
            : conflict.opponent_name
      const vars: Vars = {
        conflict: ctx.cat.conflictNames[conflict.type as 'war' | 'civilwar' | 'election'] ?? ctx.cat.conflictNames.war,
        opponent: conflict.opponent_name,
        opponentLabel: label,
        score: score(ctx.presence, conflict),
        stake: conflict.stake
          ? `At stake: ${conflict.stake}.`
          : 'Nothing is at stake, but influence still changes hands.',
        conflictActions: ctx.cat.conflictActions[kind],
      }
      const which = conflict.status === 'active' ? 'conflict-active' : 'conflict-pending'
      return situation(ctx, ctx.side, which, vars, facts)
    })
}

function stateSuggestions(ctx: Context): Suggestion[] {
  return ctx.presence.active_states.flatMap((s) => {
    const strategy = ctx.cat.states[ctx.side][s.state]
    // A conflict's own strategy comes from its situation, not its state
    if (!strategy || stateCategory(s.state).key === 'conflict') return []
    return [render(strategy, { ...ctx.vars, state: ctx.stateName(s.state) }, ctx.facts)]
  })
}

function supportedPlan(ctx: Context): Suggestion[] {
  const { presence, cat } = ctx
  const states = stateIds(presence)
  const found = conflictSuggestions(ctx)
  const native = ctx.facts.has('native')
  if (!native && states.includes('retreat')) found.push(situation(ctx, 'supported', 'retreat-active'))
  else if (!native && presence.influence > 0 && presence.influence < RETREAT_BELOW)
    found.push(situation(ctx, 'supported', 'retreat-risk'))
  else if (!native && presence.influence > 0 && presence.influence < cat.thresholds.retreatWatch)
    found.push(situation(ctx, 'supported', 'retreat-near'))
  found.push(...stateSuggestions(ctx))
  if (presence.influence > EXPANSION_AT && !states.includes('expansion'))
    found.push(situation(ctx, 'supported', 'expansion-ready'))
  if (!found.some((s) => s.urgency === 'urgent') && !presence.conflicts.some((c) => c.status === 'active'))
    found.push(situation(ctx, 'supported', 'build'))
  return found
}

function enemyPlan(ctx: Context): Suggestion[] {
  const { presence, cat } = ctx
  const states = stateIds(presence)
  const found = conflictSuggestions(ctx)
  if (ctx.facts.has('native')) {
    if (presence.influence < cat.thresholds.retreatWatch) found.push(situation(ctx, 'enemy', 'native-low'))
  } else if (states.includes('retreat')) {
    found.push(situation(ctx, 'enemy', 'retreat-active'))
  } else if (presence.influence > 0 && presence.influence < cat.thresholds.retreatWatch) {
    found.push(situation(ctx, 'enemy', 'retreat-near'))
  }
  found.push(...stateSuggestions(ctx))
  if (!found.some((s) => s.urgency === 'urgent')) found.push(situation(ctx, 'enemy', 'reduce'))
  return found
}

function mostUrgent(suggestions: readonly Suggestion[]): Urgency {
  return suggestions.reduce<Urgency>((u, s) => (URGENCY_ORDER[s.urgency] < URGENCY_ORDER[u] ? s.urgency : u), 'routine')
}

/**
 * The plan for each system a faction is in, most urgent first (then by influence, highest first).
 * The faction must be fetched with systemDetails, so control and conflict scores are known.
 */
export function factionPlans(
  faction: Faction,
  side: Side,
  sides: SquadronSides,
  options: PlanOptions = {},
): SystemPlan[] {
  const cat = options.catalogue ?? defaultCatalogue
  const stateName = options.stateName ?? defaultStateName
  const criminal = ethosesOf(faction.government).includes('criminal')
  const plans = (faction.faction_presence ?? [])
    .filter((p) => p.influence > 0)
    .map((presence): SystemPlan => {
      const native = isNativeFaction(faction.name, presence.system_name)
      const controlling = presence.system_details?.controlling_minor_faction_id === faction._id
      const facts = new Set<Fact>()
      if (native) facts.add('native')
      if (controlling) facts.add('controls')
      if (criminal) facts.add('criminal')
      const ctx: Context = {
        cat,
        faction,
        presence,
        side,
        sides,
        facts,
        vars: { faction: faction.name, influence: percent(presence.influence) },
        stateName,
      }
      const suggestions = side === 'supported' ? supportedPlan(ctx) : enemyPlan(ctx)
      suggestions.sort((a, b) => URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency])
      return {
        systemId: presence.system_id,
        systemName: presence.system_name,
        influence: presence.influence,
        controlling,
        native,
        states: stateIds(presence),
        suggestions,
        urgency: mostUrgent(suggestions),
      }
    })
  return plans.sort((a, b) => URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency] || b.influence - a.influence)
}

// --- Per system, from a system's record with every faction's details

/** One faction of a system, as the lock and rival plans compare them */
export interface Neighbour {
  id: string
  name: string
  influence: number
  controlling: boolean
  /** Stations and installations it owns here, when known */
  assets?: number
  government?: string
  /** In a conflict now, about to be, or in the day of cool-down after one */
  busy: boolean
}

/** The factions of a system fetched with factionDetails */
export function neighboursOf(system: System): Neighbour[] {
  return (system.factions ?? []).flatMap((f) => {
    const p = f.faction_details?.faction_presence
    if (!p) return []
    const states = [...p.active_states, ...p.pending_states, ...p.recovering_states]
    const busy =
      states.some((s) => stateCategory(s.state).key === 'conflict') ||
      p.conflicts.some((c) => c.status === 'active' || c.status === 'pending')
    return [
      {
        id: f.faction_id,
        name: f.name,
        influence: p.influence,
        controlling: f.faction_id === system.controlling_minor_faction_id,
        ...(f.assets === undefined ? {} : { assets: f.assets }),
        ...(f.faction_details?.government ? { government: f.faction_details.government } : {}),
        busy,
      },
    ]
  })
}

function ownsAsset(n: Neighbour): boolean {
  return n.controlling || (n.assets ?? 0) > 0
}

function kindOf(a: Neighbour, b: Neighbour): string {
  const likely = likelyConflict(a.government, b.government)
  switch (likely.kind) {
    case 'war':
      return 'a war'
    case 'election':
      return 'an election'
    case 'either':
      return 'a war or an election'
    case 'unknown':
      return 'a conflict'
  }
}

/** A way to lock an enemy's influence: bring another faction into conflict with it. */
export interface LockPlan {
  partner: Neighbour
  partnerSide: Side | undefined
  gap: number
  /** What to do, in one sentence */
  text: string
}

/**
 * Factions an enemy could be locked with: close enough in influence (the catalogue's lockRange),
 * both able to fight (over 7%, neither in or just out of a conflict), and at least one owning an
 * asset here (factions without assets pass each other without a conflict). The faction above is
 * reduced and the one below lifted until they meet, but a supported faction is never reduced and
 * an enemy never lifted; a pairing that would need either is left out. Closest first.
 */
export function lockPlans(
  enemyId: string,
  neighbours: readonly Neighbour[],
  sides: SquadronSides,
  options: PlanOptions = {},
): LockPlan[] {
  const cat = options.catalogue ?? defaultCatalogue
  const enemy = neighbours.find((n) => n.id === enemyId)
  if (!enemy || enemy.busy || enemy.influence < CONFLICT_MIN) return []
  const plans: LockPlan[] = []
  for (const partner of neighbours) {
    if (partner.id === enemy.id || partner.busy || partner.influence < CONFLICT_MIN) continue
    const gap = Math.abs(partner.influence - enemy.influence)
    if (gap > cat.thresholds.lockRange || !(ownsAsset(enemy) || ownsAsset(partner))) continue
    const partnerSide = sideOf(partner.id, sides)
    const [upper, lower] = partner.influence > enemy.influence ? [partner, enemy] : [enemy, partner]
    const canReduce = sideOf(upper.id, sides) !== 'supported'
    const canLift = sideOf(lower.id, sides) !== 'enemy'
    if (!canReduce && !canLift) continue
    const moves = [
      canReduce ? `bring ${upper.name} (${percent(upper.influence)}) down` : '',
      canLift ? `lift ${lower.name} (${percent(lower.influence)}) up` : '',
    ].filter(Boolean)
    const kind = kindOf(enemy, partner)
    plans.push({
      partner,
      partnerSide,
      gap,
      text: fill(cat.system.lock, {
        partnerLabel: partnerSide === 'supported' ? ' your faction' : partnerSide === 'enemy' ? ' your enemy' : '',
        partner: partner.name,
        moves: moves.join(' and '),
        kind,
        Kind: kind.charAt(0).toUpperCase() + kind.slice(1),
        faction: enemy.name,
      }),
    })
  }
  return plans.sort((a, b) => a.gap - b.gap)
}

/** A faction close enough to a supported faction to start a conflict with it. */
export interface RivalPlan {
  rival: Neighbour
  rivalSide: Side | undefined
  text: string
}

/**
 * Factions within 2 points of a supported faction that could go into conflict with it, said as
 * an opportunity (an enemy), a risk to steer away from (another supported faction), or a warning.
 */
export function rivalPlans(
  supportedId: string,
  neighbours: readonly Neighbour[],
  sides: SquadronSides,
  options: PlanOptions = {},
): RivalPlan[] {
  const cat = options.catalogue ?? defaultCatalogue
  const own = neighbours.find((n) => n.id === supportedId)
  if (!own || own.busy || own.influence < CONFLICT_MIN) return []
  return neighbours
    .filter(
      (n) =>
        n.id !== own.id &&
        !n.busy &&
        n.influence >= CONFLICT_MIN &&
        Math.abs(n.influence - own.influence) <= CONFLICT_GAP &&
        (ownsAsset(n) || ownsAsset(own)),
    )
    .map((rival) => {
      const rivalSide = sideOf(rival.id, sides)
      const template =
        rivalSide === 'enemy'
          ? cat.system.rivalEnemy
          : rivalSide === 'supported'
            ? cat.system.rivalSupported
            : cat.system.rivalOther
      const text = fill(template, {
        rival: rival.name,
        rivalInfluence: percent(rival.influence),
        influence: percent(own.influence),
        kind: kindOf(own, rival),
        faction: own.name,
      })
      return { rival, rivalSide, text }
    })
}

/** The texts shown when no faction can be locked with an enemy, or none is close to a supported one */
export function noPlansText(side: Side, options: PlanOptions = {}): string {
  const cat = options.catalogue ?? defaultCatalogue
  return side === 'enemy'
    ? fill(cat.system.lockNone, { lockRange: String(Math.round(cat.thresholds.lockRange * 100)) })
    : fill(cat.system.rivalNone, {})
}
