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

// Copied and modified over from src\app\utilities\fdevids.ts

/** A display name for each stored value (state, economy, ...), by kind. */
export const FDevIDs: Record<string, Record<string, { name: string }>> = {
  state: {
    null: {
      name: 'None',
    },
    none: {
      name: 'None',
    },
    boom: {
      name: 'Boom',
    },
    bust: {
      name: 'Bust',
    },
    civilunrest: {
      name: 'Civil Unrest',
    },
    civilwar: {
      name: 'Civil War',
    },
    civilliberty: {
      name: 'Civil Liberty',
    },
    election: {
      name: 'Election',
    },
    expansion: {
      name: 'Expansion',
    },
    famine: {
      name: 'Famine',
    },
    investment: {
      name: 'Investment',
    },
    lockdown: {
      name: 'Lockdown',
    },
    outbreak: {
      name: 'Outbreak',
    },
    pirateattack: {
      name: 'Pirate Attack',
    },
    retreat: {
      name: 'Retreat',
    },
    war: {
      name: 'War',
    },
    blight: {
      name: 'Blight',
    },
    drought: {
      name: 'Drought',
    },
    infrastructurefailure: {
      name: 'Infrastructure Failure',
    },
    naturaldisaster: {
      name: 'Natural Disaster',
    },
    publicholiday: {
      name: 'Public Holiday',
    },
    terrorism: {
      name: 'Terrorist Attack',
    },
    // Added to EDCD FDevIDs factionstate.csv after this list was made. The listener stores
    // whatever state the journal reports, so every state needs a display name.
    coldwar: {
      name: 'Cold War',
    },
    colonisation: {
      name: 'Colonisation',
    },
    historicevent: {
      name: 'Historic Event',
    },
    revolution: {
      name: 'Revolution',
    },
    technologicalleap: {
      name: 'Technological Leap',
    },
    tradewar: {
      name: 'Trade War',
    },
  },
  superpower: {
    alliance: {
      name: 'Alliance',
    },
    empire: {
      name: 'Empire',
    },
    federation: {
      name: 'Federation',
    },
    independent: {
      name: 'Independent',
    },
    none: {
      name: 'None',
    },
    $pirate: {
      name: 'Pirate',
    },
    pilotsfederation: {
      name: 'Pilots Federation',
    },
    thargoid: {
      name: 'Thargoid',
    },
    guardian: {
      name: 'Guardian',
    },
  },
  economy: {
    '$economy_agri;': {
      name: 'Agriculture',
    },
    '$economy_colony;': {
      name: 'Colony',
    },
    '$economy_extraction;': {
      name: 'Extraction',
    },
    '$economy_hightech;': {
      name: 'High Tech',
    },
    '$economy_industrial;': {
      name: 'Industrial',
    },
    '$economy_military;': {
      name: 'Military',
    },
    '$economy_none;': {
      name: 'None',
    },
    '$economy_refinery;': {
      name: 'Refinery',
    },
    '$economy_service;': {
      name: 'Service',
    },
    '$economy_terraforming;': {
      name: 'Terraforming',
    },
    '$economy_tourism;': {
      name: 'Tourism',
    },
    '$economy_repair;': {
      name: 'Repair',
    },
    '$economy_rescue;': {
      name: 'Rescue',
    },
    '$economy_damaged;': {
      name: 'Damaged',
    },
    '$economy_carrier;': {
      name: 'Private Enterprise',
    },
  },
  government: {
    // Law & Disorder (4.5): the game now calls anarchy factions Criminal
    '$government_anarchy;': {
      name: 'Criminal',
    },
    '$government_communism;': {
      name: 'Communism',
    },
    '$government_confederacy;': {
      name: 'Confederacy',
    },
    '$government_cooperative;': {
      name: 'Cooperative',
    },
    '$government_corporate;': {
      name: 'Corporate',
    },
    '$government_democracy;': {
      name: 'Democracy',
    },
    '$government_dictatorship;': {
      name: 'Dictatorship',
    },
    '$government_feudal;': {
      name: 'Feudal',
    },
    '$government_imperial;': {
      name: 'Imperial',
    },
    '$government_none;': {
      name: 'None',
    },
    '$government_patronage;': {
      name: 'Patronage',
    },
    '$government_prisoncolony;': {
      name: 'Prison Colony',
    },
    '$government_theocracy;': {
      name: 'Theocracy',
    },
    '$government_engineer;': {
      name: 'Workshop',
    },
  },
  security: {
    '$galaxy_map_info_state_anarchy;': {
      name: 'Anarchy',
    },
    '$galaxy_map_info_state_lawless;': {
      name: 'Lawless',
    },
    '$system_security_high;': {
      name: 'High',
    },
    '$system_security_low;': {
      name: 'Low',
    },
    '$system_security_medium;': {
      name: 'Medium',
    },
    // Law & Disorder (4.5): systems run by criminal (anarchy) factions
    '$galaxy_map_security_high_criminal;': {
      name: 'High Criminal',
    },
    '$galaxy_map_security_medium_criminal;': {
      name: 'Medium Criminal',
    },
    '$galaxy_map_security_low_criminal;': {
      name: 'Low Criminal',
    },
  },
  station: {
    coriolis: {
      name: 'Coriolis Starport',
    },
    'coriolis starport': {
      name: 'Coriolis Starport',
    },
    bernal: {
      name: 'Ocellus Starport',
    },
    'ocellus starport': {
      name: 'Ocellus Starport',
    },
    ocellus: {
      name: 'Ocellus Starport',
    },
    dodec: {
      name: 'Dodec Starport',
    },
    orbis: {
      name: 'Orbis Starport',
    },
    'orbis starport': {
      name: 'Orbis Starport',
    },
    outpost: {
      name: 'Outpost',
    },
    'civilian outpost': {
      name: 'Outpost',
    },
    'commercial outpost': {
      name: 'Outpost',
    },
    'industrial outpost': {
      name: 'Outpost',
    },
    'military outpost': {
      name: 'Outpost',
    },
    'mining outpost': {
      name: 'Outpost',
    },
    'scientific outpost': {
      name: 'Outpost',
    },
    surfacestation: {
      name: 'Planetary Outpost',
    },
    crateroutpost: {
      name: 'Planetary Outpost',
    },
    'planetary outpost': {
      name: 'Planetary Outpost',
    },
    'planetary port': {
      name: 'Planetary Port',
    },
    craterport: {
      name: 'Planetary Port',
    },
    asteroidbase: {
      name: 'Asteroid Base',
    },
    megaship: {
      name: 'Mega Ship',
    },
    onfootsettlement: {
      name: 'Settlement',
    },
  },
  happiness: {
    '$faction_happinessband1;': {
      name: 'Elated',
    },
    '$faction_happinessband2;': {
      name: 'Happy',
    },
    '$faction_happinessband3;': {
      name: 'Discontented',
    },
    '$faction_happinessband4;': {
      name: 'Unhappy',
    },
    '$faction_happinessband5;': {
      name: 'Despondent',
    },
    none: {
      name: 'None',
    },
  },
}
