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
    'The background simulation updates about once a day, at a time that drifts and is not announced. The tick reaches systems at different times, so a system can change a while after the tick time Elite BGS shows. At the tick, conflicts are scored first, then states begin and end (retreats included), and then what commanders did since the last tick (missions, trade, bounties, combat and so on) changes the factions’ influence.',
    'The tick page shows when the latest ticks happened. A value recorded before the latest tick is from the previous day, even if it reached Elite BGS later.',
  ),
  influence: term(
    'Influence',
    'Each faction’s share of influence in a system, as a percentage. The factions in a system add up to 100%. Commanders raise a faction’s influence by working for it and lower it by working against it, and the change shows at the next tick.',
    'A faction above 75% can go into Expansion. One below 2.5% in a system it is not native to goes into Retreat and can leave the system. No game data says where a faction is native, so Elite BGS counts a faction named after the system (Uniting Arque in Arque) as native there, plus a few known exceptions such as The Nameless in Carcosa. When one faction’s influence crosses another’s, the two can go into conflict.',
  ),
  'controlling-faction': term(
    'Controlling faction',
    'The faction that controls a system sets its government and owns its main station. Control changes hands only through a conflict: another faction has to win a war, civil war or election against the controlling faction for the system’s main asset.',
  ),
  states: term(
    'States',
    'A faction can be in several states at once in each system, and in different states in different systems. Active states are in effect now. Pending states may begin at a coming tick. Recovering states have ended and are wearing off. The main state is the one the game names first.',
    'States follow from what happens in the system: trade can bring a Boom, crime Civil Unrest, high influence Expansion, and conflicts War, Civil War or Election. The chips on each table show their kind (conflict, influence, economic, security, events and other) by colour and icon, with a key above the table; select kinds in the key to show only the rows with states of each selected kind.',
  ),
  conflicts: term(
    'Conflicts',
    'Factions fight over a system’s assets in conflicts. A conflict starts when one faction’s influence crosses another’s and at least one of them owns an asset (a station, settlement or installation); only factions above about 7% influence can go into conflict. The two factions’ influence is then locked until the conflict ends. A faction that doesn’t control the system and passes 60% starts a coup against the controlling faction.',
    'Factions with the same ethos (see Ethos), such as two corporate factions, hold an election, won by peaceful work: missions, trade and exploration data. Other pairs go to war, won by combat, and Criminal factions always go to war. A civil war is a war between factions that share a home system, and works the same way.',
    'A conflict lasts four to seven days. At each tick one side, or neither, wins the day. The first to win four days wins the conflict; otherwise the side with more days after the seventh wins, and an equal count is a draw. The winner takes the asset at stake from the loser, with about 1.5% of its influence; in a draw both keep their assets. If the controlling faction loses its main asset, it loses control of the system. After a war, each Odyssey settlement goes to the faction that fought most there, whoever won. A day’s cool-down follows before the two can fight again.',
  ),
  ethos: term(
    'Ethos',
    'Every government has an ethos, and the ethos of two factions decides what kind of conflict they fight. Anarchy (shown as Criminal since Law & Disorder) is Criminal. Dictatorship, Feudal, Patronage and Prison Colony are Autocrat. Corporate is Corporate. Communism, Confederacy, Cooperative and Democracy are Social. A Theocracy can be either Autocrat or Social, and the game’s data doesn’t say which.',
    'Two factions of one ethos hold an election; any other pair goes to war, and a Criminal faction always goes to war, even against another Criminal faction. A few early player factions have more than one ethos and hold elections with factions of each, which the game’s data doesn’t show either. So the conflict risk warning on a system’s page names the kind of conflict that is likely, not certain. It can’t point out a coming civil war, because EDDN doesn’t report factions’ home systems.',
  ),
  expansion: term(
    'Expansion',
    'A faction with more than 75% influence in a system can go into Expansion and move into another populated system nearby. The expansion targets on a system’s page show where it could go and the most likely target.',
  ),
  powerplay: term(
    'PowerPlay',
    'Twelve powers compete for control of systems. A power holds each of its systems as Exploited, Fortified or Stronghold, from weakest to strongest, and commanders pledged to it reinforce them. It can acquire unoccupied systems within 20 light years of its Fortified systems or 30 light years of its Strongholds: a power that reaches 30% of the points needed starts an acquisition conflict, and two or more powers past that mark contest the system.',
    'PowerPlay states and control change weekly, on Thursdays at 07:00 UTC. Elite BGS shows the latest values reported, with no history, and marks values reported before the current week began. Pledge to a power on your profile for lists of its systems in a Boom to acquire or reinforce.',
  ),
  security: term(
    'Security',
    'How safe a system is: low, medium or high, or Criminal for a system run by a Criminal faction (called Anarchy before the Law & Disorder update). Handing in bounties for wanted ships raises it. Murdering a faction’s clean ships or people lowers the system’s security and that faction’s influence. Security states such as Lockdown, Civil Unrest and Civil Liberty follow from it.',
  ),
  smuggling: term(
    'Smuggling',
    'Selling illegal or stolen goods on a station’s black market lowers the influence of the faction that owns the station, and its economy (or its security, for weapons). At a station owned by a Criminal faction it raises that faction’s influence instead. In an election, smuggling counts as a tie-breaker at a station the faction owns that has a black market.',
  ),
  happiness: term(
    'Happiness',
    'How the population of a system feels about a faction. The game reports five levels, from Elated through Happy, Discontented and Unhappy to Despondent. It has little effect on the BGS now, so Elite BGS shows it on system pages only.',
  ),
  stations: term(
    'Stations',
    'Starports, outposts, planetary ports and settlements, with their type, owner, economy and services. A settlement can be seen as a commander approaches it, before anyone docks there: its type and distance from the star are then not known yet, and fill in once someone docks.',
  ),
  installations: term(
    'Installations',
    'Orbital assets you can’t dock at, such as communications, research and military installations, and those colonies build. Factions fight wars and elections over them like stations, so a faction whose only asset in a system is an installation can still go into conflict there. They are easy to forget for that reason.',
    'Elite BGS learns installations two ways. A commander’s signal scan names the installations in range, which confirms them, but not their owner. A conflict’s stake names the asset each side holds: a stake that isn’t a known station is listed as an installation owned by that side, marked as not identified until a scan confirms it, since it could be a station nobody has docked at yet. Owners change only through conflicts.',
  ),
  markets: term(
    'Markets',
    'Each station’s commodity market as a commander last saw it: what it pays for each good it buys, what it asks for each good it sells, and how much it wants or has. Elite BGS keeps only the latest market of each station, and drops one nobody has reported for 30 days. Fleet carriers and construction sites are left out.',
    'Prices follow the background simulation. A station whose owner is in Boom or Expansion usually pays more, and lower security often pays more too. Population, station size and the strength of the station’s economy decide how much it trades: stations built by colonisation report their economies’ combined strength, and the strongest trade the most. With each market Elite BGS keeps the owner’s states and the system’s security, government and population at the time, so the Markets page can compare them.',
  ),
  outfitting: term(
    'Outfitting and shipyards',
    'Each station’s outfitting (the modules it sells) and shipyard (the ships it sells) as a commander last saw them. Elite BGS keeps only the latest of each, and drops one nobody has reported for 30 days. Tools report them when a commander opens the outfitting or shipyard screen, so a station that nobody has opened lately is missing even if it sells what you want.',
    'Stock depends on the station: its type and size, its economy, the system’s security and the owner’s states all play a part, and the Outfitting page compares them. Modules sold only for merc coins (pre-engineered gear) are left out when the report says so.',
  ),
  'black-markets': term(
    'Black markets',
    'Many stations have a black market, which buys what the station’s own market won’t: stolen cargo of any kind, and goods that are illegal in that station’s jurisdiction, such as slaves or battle weapons where they are banned. What is illegal depends on the station, so a good legal in one system can be contraband in the next.',
    'Elite BGS knows which stations have a black market from their services, and what is illegal at a station from its market reports, when the tool that sent the report includes it (not every tool does). Nothing shared through EDDN says what a black market pays, so Elite BGS shows no black market prices: the galactic average price that markets list for a good is a guide to its value. Low security and Criminal systems are the usual places to sell.',
  ),
  updates: term(
    'Last updated',
    'Elite BGS only learns about a system when a commander running a tool that shares data visits it, so quiet systems can be days out of date. Each page says when its data last changed and whether that was since the latest tick.',
  ),
} as const satisfies Record<string, GlossaryTerm>

export type GlossaryId = keyof typeof GLOSSARY
