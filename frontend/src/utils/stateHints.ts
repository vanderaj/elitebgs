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

// How commanders can make each faction state last longer or end sooner, in a line or two: shown
// when hovering over a state chip or the State card, and in full in the Guide. Summarised in our
// own words from The Complete Elite Dangerous Background Simulation Guide by Cmdr Purrfect
// (https://sinc.science/bgsguide.pdf); keep each line short enough for a tooltip.

/** One hint: what it does ("Extend", "End", "Win days"...) and how */
export interface StateHint {
  label: string
  text: string
}

const ECONOMY_UP = 'profitable trade, economic missions, exploration data'
const ECONOMY_DOWN = 'trade at a loss, smuggling, missions against it'
const CONFLICT_LENGTH = 'until one side wins 4 days, 7 days at most'

function hints(...pairs: [string, string][]): readonly StateHint[] {
  return pairs.map(([label, text]) => ({ label, text }))
}

// State keys as the API sends them
export const STATE_HINTS: Readonly<Record<string, readonly StateHint[]>> = {
  none: hints(['Leave', 'raise its economy (trade, missions, data) or security (bounties)']),
  boom: hints(['Extend', `${ECONOMY_UP}, donations`], ['End', ECONOMY_DOWN]),
  investment: hints(['Extend', ECONOMY_UP], ['End', ECONOMY_DOWN]),
  bust: hints(['Extend', ECONOMY_DOWN], ['End', ECONOMY_UP]),
  famine: hints(['Extend', 'smuggling, trade at a loss'], ['End', 'food trade, food donations, famine missions']),
  civilliberty: hints(['Extend', 'bounties, combat missions for it'], ['End', 'murders, combat missions against it']),
  civilunrest: hints(
    ['Extend', 'murders, violent crime, combat missions against it'],
    ['End', 'bounties, clearing hostile signal sources, combat missions for it'],
  ),
  lockdown: hints(['Extend', 'murders, illegal weapons, missions against it'], ['End', 'bounties: nothing else helps']),
  pirateattack: hints(
    ['Extend', 'leave pirate signal sources alone'],
    ['End', 'bounties, clearing pirate signal sources, pirate lord missions'],
  ),
  terrorism: hints(
    ['Extend', 'murders, violent crime'],
    ['End', 'bounties, security missions, clearing terrorist signal sources'],
  ),
  expansion: hints(
    ['Avoid', 'keep influence under 75%: once pending it can’t be stopped'],
    ['Steer', 'raise the system it should expand from above the others'],
  ),
  retreat: hints(
    ['Stay', 'lift it above 2.5% from day 4: bounties, trade, missions, data'],
    ['Leave', 'keep it under 2.5% to the end: murders, missions against it'],
  ),
  war: hints(['Win days', 'combat bonds, bounties, combat missions'], ['Length', CONFLICT_LENGTH]),
  civilwar: hints(['Win days', 'combat bonds, bounties, combat missions'], ['Length', CONFLICT_LENGTH]),
  election: hints(['Win days', 'missions, trade, donations, exploration data'], ['Length', CONFLICT_LENGTH]),
  blight: hints(['Cause', 'random; can lead to Famine'], ['End', 'deliver agronomic treatment from stations']),
  drought: hints(
    ['Cause', 'random; can lead to Infrastructure Failure'],
    ['End', 'deliver water and emergency supplies'],
  ),
  outbreak: hints(['Cause', 'random'], ['End', 'outbreak donation and data missions; bounties don’t help']),
  infrastructurefailure: hints(
    ['Cost', 'influence and security fall every day'],
    ['End', 'bounties, power restore missions, machinery trade, or wait'],
  ),
  naturaldisaster: hints(['Cause', 'random and rare'], ['End', 'missions, trade, exploration data, bounties']),
  publicholiday: hints(['Cause', 'things going well for the faction'], ['Length', '2 days']),
}

/** The hints for a state, or none for a state new to the game */
export function stateHints(state: string | undefined): readonly StateHint[] {
  return state === undefined ? [] : (STATE_HINTS[state] ?? [])
}

/** The hints as tooltip lines ("Extend: …"), or undefined when there are none */
export function stateHintText(state: string | undefined): string | undefined {
  const lines = stateHints(state).map((h) => `${h.label}: ${h.text}`)
  return lines.length ? lines.join('\n') : undefined
}
