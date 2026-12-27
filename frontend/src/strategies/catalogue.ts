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

// The squadron strategy catalogue: the words, urgencies, per-state strategies and tunable
// thresholds of the Squadron page, kept as data in bgs.json so strategies are added or changed
// there without touching code (README.md beside it explains the format). This module checks the
// data when it loads, and renders a strategy for one situation: it fills in {placeholders} and
// keeps only the lines whose conditions hold. utils/squadron.ts decides which situations apply.

import data from './bgs.json'

export const SIDES = ['supported', 'enemy'] as const
export type Side = (typeof SIDES)[number]

export const URGENCIES = ['urgent', 'soon', 'routine'] as const
/** How soon a suggestion matters: urgent (this tick), soon (the next few days) or routine. */
export type Urgency = (typeof URGENCIES)[number]

/** Facts about a faction in a system that a line can depend on (`if` / `unless`) */
export const FACTS = ['criminal', 'native', 'controls', 'opponentSupported', 'opponentEnemy'] as const
export type Fact = (typeof FACTS)[number]

/** One line of text: always shown, or only when every `if` fact holds and no `unless` fact does */
export type Line = string | { text: string; if?: Fact[]; unless?: Fact[] }

export interface Strategy {
  urgency: Urgency
  title: string
  actions: Line[]
}

/** The situations utils/squadron.ts recognises, by side; each has a strategy in the catalogue */
export const SITUATIONS = {
  supported: [
    'conflict-active',
    'conflict-pending',
    'retreat-active',
    'retreat-risk',
    'retreat-near',
    'expansion-ready',
    'build',
  ],
  enemy: ['conflict-active', 'conflict-pending', 'retreat-active', 'retreat-near', 'native-low', 'reduce'],
} as const satisfies Record<Side, readonly string[]>
export type Situation<S extends Side> = (typeof SITUATIONS)[S][number]

export const SYSTEM_TEXTS = ['lock', 'lockNone', 'rivalEnemy', 'rivalSupported', 'rivalOther', 'rivalNone'] as const
export type SystemText = (typeof SYSTEM_TEXTS)[number]

// The placeholders each part of the catalogue may use. {conflictActions} stands alone on its line
// and becomes the conflict's actions (from conflictActions), several lines.
const PLAN_VARS = [
  'faction',
  'influence',
  'state',
  'conflict',
  'opponent',
  'opponentLabel',
  'score',
  'stake',
  'conflictActions',
] as const
const SYSTEM_VARS = [
  'faction',
  'influence',
  'partner',
  'partnerLabel',
  'moves',
  'kind',
  'Kind',
  'rival',
  'rivalInfluence',
  'lockRange',
] as const

export interface Catalogue {
  source: { title: string; author: string; version: string; url: string }
  thresholds: { retreatWatch: number; expansionWatch: number; lockRange: number }
  conflictNames: Record<'war' | 'civilwar' | 'election', string>
  conflictActions: Record<'war' | 'election', string[]>
  general: Record<Side, Strategy>
  situations: { [S in Side]: Record<Situation<S>, Strategy> }
  /** By state key as the API sends it ("boom"); a state with no entry gets no strategy */
  states: Record<Side, Record<string, Strategy>>
  system: Record<SystemText, string>
}

// --- Checking the data

type Problems = string[]

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkText(text: unknown, where: string, vars: readonly string[], problems: Problems): void {
  if (typeof text !== 'string' || !text.trim()) {
    problems.push(`${where}: must be text`)
    return
  }
  for (const [, name] of text.matchAll(/\{(\w+)\}/g)) {
    if (!vars.includes(name ?? '')) problems.push(`${where}: unknown placeholder {${name}}`)
  }
}

function checkFacts(value: unknown, where: string, problems: Problems): void {
  if (value === undefined) return
  if (!Array.isArray(value) || value.some((f) => !(FACTS as readonly unknown[]).includes(f))) {
    problems.push(`${where}: must be a list of ${FACTS.join(', ')}`)
  }
}

function checkLine(line: unknown, where: string, vars: readonly string[], problems: Problems): void {
  if (typeof line === 'string') return checkText(line, where, vars, problems)
  if (!isObject(line)) {
    problems.push(`${where}: must be text or { "text", "if", "unless" }`)
    return
  }
  checkText(line.text, `${where}.text`, vars, problems)
  checkFacts(line.if, `${where}.if`, problems)
  checkFacts(line.unless, `${where}.unless`, problems)
  for (const key of Object.keys(line)) {
    if (!['text', 'if', 'unless'].includes(key)) problems.push(`${where}: unknown key "${key}"`)
  }
}

function checkStrategy(value: unknown, where: string, vars: readonly string[], problems: Problems): void {
  if (!isObject(value)) {
    problems.push(`${where}: missing`)
    return
  }
  if (!(URGENCIES as readonly unknown[]).includes(value.urgency)) {
    problems.push(`${where}.urgency: must be one of ${URGENCIES.join(', ')}`)
  }
  checkText(value.title, `${where}.title`, vars, problems)
  if (!Array.isArray(value.actions)) problems.push(`${where}.actions: must be a list`)
  else value.actions.forEach((line, i) => checkLine(line, `${where}.actions[${i}]`, vars, problems))
}

function checkNumber(value: unknown, where: string, problems: Problems): void {
  if (typeof value !== 'number' || !(value > 0 && value < 1))
    problems.push(`${where}: must be a fraction between 0 and 1`)
}

function checkTexts(value: unknown, keys: readonly string[], where: string, problems: Problems): void {
  if (!isObject(value)) {
    problems.push(`${where}: missing`)
    return
  }
  for (const key of keys) {
    const list = value[key]
    if (!Array.isArray(list) || list.length === 0) problems.push(`${where}.${key}: must be a list of text`)
    else list.forEach((t, i) => checkText(t, `${where}.${key}[${i}]`, [], problems))
  }
}

/** Every problem with a catalogue, each naming where it is; none means it is usable. */
export function catalogueProblems(value: unknown): string[] {
  const problems: Problems = []
  if (!isObject(value)) return ['the catalogue must be an object']
  const source = value.source
  if (!isObject(source) || ['title', 'author', 'version', 'url'].some((k) => typeof source[k] !== 'string')) {
    problems.push('source: needs title, author, version and url')
  }
  const thresholds = isObject(value.thresholds) ? value.thresholds : {}
  checkNumber(thresholds.retreatWatch, 'thresholds.retreatWatch', problems)
  checkNumber(thresholds.expansionWatch, 'thresholds.expansionWatch', problems)
  checkNumber(thresholds.lockRange, 'thresholds.lockRange', problems)
  const names = isObject(value.conflictNames) ? value.conflictNames : {}
  for (const key of ['war', 'civilwar', 'election']) checkText(names[key], `conflictNames.${key}`, [], problems)
  checkTexts(value.conflictActions, ['war', 'election'], 'conflictActions', problems)
  for (const side of SIDES) {
    const general = isObject(value.general) ? value.general[side] : undefined
    checkStrategy(general, `general.${side}`, [], problems)
    const situations = isObject(value.situations) && isObject(value.situations[side]) ? value.situations[side] : {}
    for (const situation of SITUATIONS[side]) {
      checkStrategy(situations[situation], `situations.${side}.${situation}`, PLAN_VARS, problems)
    }
    for (const key of Object.keys(situations)) {
      if (!(SITUATIONS[side] as readonly string[]).includes(key)) {
        problems.push(`situations.${side}.${key}: not a situation the engine knows (${SITUATIONS[side].join(', ')})`)
      }
    }
    const states = isObject(value.states) && isObject(value.states[side]) ? value.states[side] : undefined
    if (!states) problems.push(`states.${side}: missing`)
    else
      for (const [state, s] of Object.entries(states)) checkStrategy(s, `states.${side}.${state}`, PLAN_VARS, problems)
  }
  const system = isObject(value.system) ? value.system : {}
  for (const key of SYSTEM_TEXTS) checkText(system[key], `system.${key}`, SYSTEM_VARS, problems)
  return problems
}

/** The catalogue, checked: a broken one stops the page loudly rather than giving wrong advice. */
export function parseCatalogue(value: unknown): Catalogue {
  const problems = catalogueProblems(value)
  if (problems.length) throw new Error(`Squadron strategy catalogue: ${problems.join('; ')}`)
  return value as Catalogue
}

export const catalogue: Catalogue = parseCatalogue(data)

// --- Rendering

export type Vars = Partial<
  Record<(typeof PLAN_VARS)[number] | (typeof SYSTEM_VARS)[number], string | readonly string[]>
>

/** A filled-in strategy, ready to show */
export interface Suggestion {
  urgency: Urgency
  title: string
  actions: readonly string[]
}

/** Fill {placeholders} in one text; a missing value leaves an empty string. */
export function fill(text: string, vars: Vars): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = vars[name as keyof Vars]
    return Array.isArray(value) ? value.join(' ') : ((value as string | undefined) ?? '')
  })
}

function holds(line: Line, facts: ReadonlySet<Fact>): boolean {
  if (typeof line === 'string') return true
  return (line.if ?? []).every((f) => facts.has(f)) && !(line.unless ?? []).some((f) => facts.has(f))
}

/** A strategy for this faction and system: lines whose conditions fail, or that fill to nothing, are left out. */
export function render(strategy: Strategy, vars: Vars, facts: ReadonlySet<Fact> = new Set()): Suggestion {
  const actions = strategy.actions
    .filter((line) => holds(line, facts))
    .flatMap((line) => {
      const text = typeof line === 'string' ? line : line.text
      const whole = /^\{(\w+)\}$/.exec(text.trim())
      const value = whole ? vars[whole[1] as keyof Vars] : undefined
      return Array.isArray(value) ? value : [fill(text, vars)]
    })
    .map((text) => text.trim())
    .filter(Boolean)
  return { urgency: strategy.urgency, title: fill(strategy.title, vars), actions }
}
