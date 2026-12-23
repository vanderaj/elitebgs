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

// Factions that appear in EDDN messages but take no part in the BGS: engineers, prison
// operators and the Pilots' Federation.
export const nonBGSFactions: readonly string[] = [
  'Aegis Defense',
  'Alliance Incarceration Concern',
  'Bill Turner',
  'Broo Tarquin',
  'Canonn Gnosis Division',
  'Captain Banner',
  'Chloe Sedesi',
  'Colonel Bris Dekker',
  'Didi Vatermann',
  'Elui Shera',
  'Elvira Martuuk',
  'Etienne Dorn',
  'Federal Internment Corporation',
  'Felicity Farseer',
  'Hera Tani',
  'Imperial Detainment Company',
  'Independent Detention Foundation',
  'Juri Ishmaak',
  'Kit Lange',
  'Lei Cheung',
  'Lex Avermann',
  'Liz Ryder',
  'Lori Jameson',
  'Marco Qwent',
  'Marsha Hicks',
  "Matt 'The Gunner' Sorbis",
  'Mel Brandon',
  'Petra Olmanova',
  "Pilots' Federation Local Branch",
  'Pilots Federation Local Branch', // incase some idiot sends old data
  'Professor Palin',
  'Ram Tah',
  'Selene Jean',
  'The Dweller',
  'The Sarge',
  'Tiana Fortune',
  "Tod 'The Blaster' McQuinn",
  'Trin Falcour',
  'Zacariah Nemo',
  'Jude Navarro',
  'Domino Green',
  'Hero Ferrari',
]

// Factions the game lists in systems (at a fixed influence of about 1%), so they stay in the
// factions lists, but whose stations are not BGS assets: the Independent Rescue Coalition's
// rescue megaships, which can move and are often left abandoned.
export const nonBGSStationOwners: readonly string[] = ['Independent Rescue Coalition']
