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

// The BGS terms the Guide explains, in the order it lists them. Each field's help links to
// the term that explains it (fields.ts), so the short description stays short.

export interface GlossaryTerm {
  term: string
  paragraphs: readonly string[]
}

function term(name: string, ...paragraphs: string[]): GlossaryTerm {
  return { term: name, paragraphs }
}

export const GLOSSARY = {
  tick: term(
    'Tick',
    'The background simulation updates about once a day, at a time that drifts and is not announced. At the tick, what commanders did since the last one (missions, trade, bounties, combat and so on) changes the factions’ influence and states.',
    'The tick page shows when the latest ticks happened. A value recorded before the latest tick is from the previous day, even if it reached Elite BGS later.',
  ),
  influence: term(
    'Influence',
    'Each faction’s share of influence in a system, as a percentage. The factions in a system add up to 100%. Commanders raise a faction’s influence by working for it and lower it by working against it, and the change shows at the next tick.',
    'Influence drives most states: a faction with high influence can go into Expansion, and one whose influence stays very low can be made to retreat from the system. When another faction’s influence comes close to the controlling faction’s, they can go into conflict.',
  ),
  'controlling-faction': term(
    'Controlling faction',
    'The faction that controls a system sets its government and owns its main station. Control changes hands only through a conflict: a faction has to win a war, civil war or election against the controlling faction for the system’s main asset.',
  ),
  states: term(
    'States',
    'A faction can be in several states at once in each system, and in different states in different systems. Active states are in effect now. Pending states may begin at a coming tick. Recovering states have ended and are wearing off. The main state is the one the game names first.',
    'States follow from what happens in the system: trade can bring a Boom, crime Civil Unrest, high influence Expansion, and conflicts War, Civil War or Election. The chips on each table are coloured by kind (conflict, influence, economic, security, events and other), with a key above the table.',
  ),
  happiness: term(
    'Happiness',
    'How the population of a system feels about a faction. The game reports five levels, from Elated through Happy, Discontented and Unhappy to Despondent.',
  ),
  conflicts: term(
    'Conflicts',
    'Factions fight over a system’s assets in conflicts. Wars and civil wars are won by combat; elections by peaceful work such as missions and trade. A conflict is pending for a while and then active.',
    'At each tick one side, or neither, wins the day. The first faction to win four days wins the conflict and takes the asset at stake (a station or settlement) from the loser. If the controlling faction loses its main asset, it loses control of the system.',
  ),
  expansion: term(
    'Expansion',
    'A faction with more than 75% influence in a system can go into Expansion and move into another populated system nearby. The expansion targets on a system’s page show where it could go and the most likely target.',
  ),
  stations: term(
    'Stations',
    'Starports, outposts, planetary ports and settlements, with their type, owner, economy and services. A settlement can be seen as a commander approaches it, before anyone docks there: its type and distance from the star are then not known yet, and fill in once someone docks.',
  ),
  updates: term(
    'Last updated',
    'Elite BGS only learns about a system when a commander running a tool that shares data visits it, so quiet systems can be days out of date. Each page says when its data last changed and whether that was since the latest tick.',
  ),
} as const satisfies Record<string, GlossaryTerm>

export type GlossaryId = keyof typeof GLOSSARY
