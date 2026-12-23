# Spansh dump import: field mapping

Status: implemented in `eddn_listener/src/spansh/import.ts` (conversion in `eddn_listener/src/spansh/convert.ts`). How to run it on a new installation is in [docs/ops/seeding.md](../ops/seeding.md). This document records what the Spansh dumps contain and how each field maps to Elite BGS.

## Sources and sample

| File | Size (gzip, 2026-12-19) | Shape |
|---|---|---|
| `galaxy_populated.json.gz` | 4.8 GB | JSON array, one system per line, with factions, bodies and stations |
| `galaxy_stations.json.gz` | 4.8 GB | Same record shape, for every system with a station, including unpopulated ones |
| `factions.json.gz` | 18 MB | One faction per line: name, allegiance, government, list of systems |

Method: the first 2,000 records of each galaxy file and the first 5,000 factions were streamed (`curl | gunzip | head`) and every field path was profiled. Values were compared with a 30-minute EDDN capture (5,764 BGS journal messages) and with records our listener produced from it. 60 stations appeared in both, which was used to verify the station type and service mappings. The dumps are sorted by `id64`, so the sample leans towards one region of the galaxy. Rare optional fields may be missing from this sample.

## Which files to use

- **`galaxy_populated` is enough for classic BGS.** It has every populated system with its factions (influence, states) and all stations.
- **`galaxy_stations` adds nothing for BGS.** Its extra systems are unpopulated (colonisation depots, carriers), and its system fields are the same. Skip it, which saves a second 4.8 GB download. It becomes relevant when colonisation is added.
- **`factions.json` is an index only.** It has no influence or states, and it lists each controlled system twice (once with `isControllingFaction: true`). Everything in it can be derived from `galaxy_populated`. Skip it.

## Keys

| Elite BGS | Spansh | Notes |
|---|---|---|
| system `system_address` | `id64` | Same value as the journal `SystemAddress` |
| station `market_id` | `stations[].id` | Same value as the journal `MarketID` |
| faction key | lower-cased `factions[].name` | No faction ID in either source |

Stations appear in **two places**: top-level `stations[]` and `bodies[].stations[]` (stations orbiting or on a body). The importer must merge both lists, de-duplicated by `id`.

## Systems (`ebgssystemv5`)

| Elite BGS | Spansh | Transform |
|---|---|---|
| `name`, `name_lower` | `name` | lower-case for `name_lower` |
| `x`, `y`, `z` | `coords.x/y/z` | apply the listener's `correctCoordinates()` rounding |
| `population` | `population` | — |
| `government` | `government` | display name → journal symbol via FDevIDs `government.csv`, lower-cased (`Democracy` → `$government_democracy;`) |
| `allegiance` | `allegiance` | lower-case (`Federation` → `federation`) |
| `security` | `security` | via FDevIDs `security.csv` (`Low` → `$system_security_low;`, `Low Criminal` → `$galaxy_map_security_low_criminal;`) |
| `primary_economy`, `secondary_economy` | `primaryEconomy`, `secondaryEconomy` | via FDevIDs `economy.csv` (`High Tech` → `$economy_hightech;`) |
| `state` | `controllingFaction.state` | via FDevIDs `factionstate.csv`, lower-cased (`Civil Unrest` → `civilunrest`). **Absent when the state is None** (present in 778 of 2,000): default to `none` |
| `controlling_minor_faction(_cased)` | `controllingFaction.name` | — |
| `factions[]` | `factions[].name` | link to the faction documents created in the same import |
| `conflicts` | — | **Not in Spansh.** Leave empty; EDDN fills it in |
| `updated_at` | `date` (system) / `timestamps.factions` | use `timestamps.factions` for BGS data where present (1,974 of 2,000) |

## Factions (`ebgsfactionv5`, `faction_presence[]`)

| Elite BGS | Spansh | Transform |
|---|---|---|
| `name`, `allegiance`, `government` | `factions[].name/allegiance/government` | as for systems |
| `faction_presence[].influence` | `factions[].influence` | float 0–1, same scale as the journal |
| `faction_presence[].state` | `factions[].state` | FDevIDs `factionstate.csv` |
| `active_states[]` | `factions[].activeStates[].state` | `[{ state }]` |
| `pending_states[]`, `recovering_states[]` | `pendingStates[]`, `recoveringStates[]` with `trend` | `[{ state, trend }]` |
| `happiness` | — | **Not in Spansh.** Leave unset; EDDN fills it in |
| `conflicts` | — | **Not in Spansh** |
| `updated_at` | system `timestamps.factions` | — |

Non-BGS factions (engineers, Pilots' Federation) must be filtered with `src/non-bgs-factions.ts`, as the listener does.

## Stations (`ebgsstationv5`)

| Elite BGS | Spansh | Transform |
|---|---|---|
| `name`, `market_id` | `name`, `id` | `realName` (183 records) is the display name for some colonisation sites; keep `name` |
| `system`, `system_id` | parent system | — |
| `type` | `type` | hand-written table, below |
| `government` | `government` | FDevIDs, plus station-only values seen in the sample (`Private Ownership`, `Megaconstruction`), which need their own mapping |
| `allegiance` | `allegiance` | **Absent when Independent** (only 1,158 of 5,182 have it): default to `independent` |
| `controlling_minor_faction` | `controllingFaction` | `FleetCarrier` marks a carrier |
| `state` | `controllingFactionState` | FDevIDs `factionstate.csv`; `null` → `none` |
| `economy` | `primaryEconomy` | FDevIDs `economy.csv` |
| `all_economies[]` | `economies` object | `{ "Refinery": 310.0 }` → `{ name: "$economy_refinery;", proportion: 3.1 }`: Spansh stores **proportion × 100** |
| `distance_from_star` | `distanceToArrival` | — |
| `services[]` | `services[]` | hand-written table, below |
| `updated_at` | `updateTime` | — |

**Skip fleet carriers** (`type: "Drake-Class Carrier"` or `controllingFaction: "FleetCarrier"`). The listener rejects them, and they move.

Spansh `stations[].state` (`Construction`, `DamagedHuman`, `UnderRepairs`) is the station's physical condition, not a BGS state. We have no field for it today.

### Station types

| Spansh | Journal `StationType` (stored lower-cased) | Verified |
|---|---|---|
| Coriolis Starport | `Coriolis` | yes |
| Orbis Starport | `Orbis` | yes |
| Ocellus Starport | `Ocellus` (older data: `Bernal`) | no |
| Dodec Starport | `Dodec` | yes |
| Outpost | `Outpost` | no |
| Asteroid base | `AsteroidBase` | no |
| Planetary Port | `CraterPort` | no |
| **Planetary Outpost** | **`CraterOutpost` or `SurfaceStation`**: Spansh merges the two | yes, both seen |
| Settlement, Surface Settlement | `OnFootSettlement` | no |
| Mega ship | `MegaShip`, when a faction of the system owns it (others skipped as `megaship not owned by a system faction`) | no |
| Space Construction Depot | `SpaceConstructionDepot`: skipped until colonisation is tracked | yes |
| Planetary Construction Depot | `PlanetaryConstructionDepot`: skipped | no |
| Drake-Class Carrier | `FleetCarrier`: skipped | yes |
| (missing, on a body: about 112,000 in the December 2026 dump) | no type: imported as an `ApproachSettlement` message (no type or distance, as EDDN's approach messages), so the station is stored until someone docks | yes: surface settlements with a latitude and longitude, about 74,000 with an owner |
| (missing, in orbit) | skipped as `no-type` | — |

`Planetary Outpost` loses information. The importer stores `crateroutpost`, and the next EDDN `Docked` message corrects it. Stations whose government is `Megaconstruction` (colonisation builds) are skipped too, as are stations named `Planetary Construction Site: …` or `Orbital Construction Site: …`, some of which keep a plain government.

Spansh has no installations (listening posts, relay stations and other orbital installations) and no stronghold carriers. Only 2 of 665 installations seen in EDDN signal scans matched any Spansh station, so the typeless body stations above aren't installations. The listener records installations from EDDN alone (`docs/ops/seeding.md`).

### Station services

Verified on stations present in both sources, unless marked.

| Spansh | Journal | | Spansh | Journal |
|---|---|---|---|---|
| Dock | `dock` | | Missions Generated | `missionsgenerated` |
| Autodock | `autodock` | | On Dock Mission | `ondockmission` (unverified) |
| Market | `commodities` | | Outfitting | `outfitting` |
| Contacts | `contacts` | | Shipyard | `shipyard` |
| Crew Lounge | `crewlounge` | | Shop | `shop` |
| Social Space | `socialspace` | | Livery | `livery` |
| Bartender | `bartender` | | Tuning | `tuning` (unverified) |
| Flight Controller | `flightcontroller` | | Workshop | `engineer` |
| Station Menu | `stationMenu` | | Universal Cartographics | `exploration` |
| Station Operations | `stationoperations` | | Vista Genomics | `vistagenomics` |
| Refuel | `refuel` | | Search and Rescue | `searchrescue` |
| Repair | `repair` | | Powerplay | `powerplay` |
| Restock | `rearm` | | Black Market | `blackmarket` |
| Apex Interstellar | `apexinterstellar` | | Frontline Solutions | `frontlinesolutions` |
| Pioneer Supplies | `pioneersupplies` | | Construction Services | `colonisationcontribution` |
| Record Cleaner | `UnderworldContact` | | Fleet Carrier Fuel | `carrierfuel` (carrier only; skipped) |
| Fleet Carrier Management | `carriermanagement` (carrier only; skipped) | | Fleet Carrier Administration | unverified (carrier only; skipped) |
| Material Trader | `materialtrader` (unverified) | | Technology Broker | `techBroker` (unverified) |
| Interstellar Factors Contact | `UnderworldContact`: replaced by the Record Cleaner in Law & Disorder (4.5) | | Refinery Contact | `refinery` (unverified) |
| Redemption Office | `voucherredemption` (unverified) | | Squadron Bank | `squadronBank` (unverified) |
| System Colonisation | `registeringcolonisation` | | Missions | `missions` |

`System Colonisation` (offered by finished starports and outposts) was checked against EDDN on Kojima Enterprise; `Construction Services` is offered by construction depots. Law & Disorder (4.5) changed no BGS journal events (FSDJump, Location, Docked); its new events are player crimes and bounties, which Elite BGS ignores for now. It renamed Anarchy to "Criminal" and unoccupied security to "Un-policed" in the game's display only: the journal symbols and Spansh's values (`Anarchy`) are unchanged.

A Spansh service missing from the table is counted as unmapped in the import report rather than guessed.

## Enum translation

Use the EDCD FDevIDs CSVs (`economy.csv`, `government.csv`, `security.csv`, `factionstate.csv`), which map journal symbols to the display names Spansh uses. They cover every value in the sample except:

| Spansh | Table | Journal symbol |
|---|---|---|
| `Anarchy` (government) | `government.csv` calls it `Criminal` | `$government_Anarchy;` |
| `Anarchy` (security) | `security.csv` calls it `Un-Policed` | `$GAlAXY_MAP_INFO_state_anarchy;` (Frontier's spelling) |

State names that differ from the journal: `Terrorist Attack` → `Terrorism`. FDevIDs already maps this. Our `backend/src/fdevids.ts` is missing six states that appear in FDevIDs (`coldwar`, `colonisation`, `historicevent`, `revolution`, `technologicalleap`, `tradewar`). Generate it from the CSVs in Phase 1.

## Present in Spansh but out of scope for now

- **Powerplay 2.0:** `controllingPower`, `powers[]`, `powerState`, `powerConflictProgress[]`, `powerStateControlProgress`, `powerStateReinforcement`, `powerStateUndermining`, with their timestamps. Planned for after the modernization. The Phase 1 schema should leave room for them.
- **Colonisation:** construction depots, `System Colonisation` service, `realName`, station `state: Construction`. Planned for later.
- Not BGS: bodies (orbital data, materials, rings), markets, shipyards, outfitting, carrier docking access and names.

## What the import cannot provide

Conflicts, faction happiness, and any history before the dump date. The importer writes **one history entry** per imported system, faction presence and station, marked `updated_by: "Spansh"` and dated from the Spansh timestamps, so charts have a starting point. EDDN supplies everything after that.

## How the importer works

- **Through the listener:** each system record becomes an `FSDJump`-shaped message and each station a `Docked`-shaped one, and both go through the listener's own `trackSystem`. Stored shapes, history and the master/history transaction are therefore exactly what EDDN data produces. `journal.source = 'Spansh'` sets `updated_by`, and `journal.trustedSource` skips the software lists but keeps the timestamp checks.
- **Newer data wins:** a system or station is skipped when the database already has a copy updated at or after the Spansh timestamp, so EDDN data that arrived after the dump survives a re-import. A faction's presence is updated only when its system's message was accepted.
- **Safe to re-run:** a second run imports only what is still missing or older. Stations whose owner faction is first seen in a system processed later are rejected on the first pass (`station-system-or-faction-unknown`) and picked up by a second pass.
- **Concurrency:** the work is CPU-bound, so the import shards across processes (`--shard k/N` takes every Nth system), with `--concurrency` records in flight per process. Unique indexes on faction `name_lower`, system `system_address` and station `market_id` (migration `backend/migrations/20261220-unique-keys.ts`) stop concurrent writers from creating duplicates; the listener retries a transaction that hits one.
- **No BGS, not imported:** systems with no minor factions besides the non-BGS ones, and prison megaship systems (government `Prison`, run by e.g. the Independent Detention Foundation; two in the 2026-12-19 dump). The listener rejects the same systems from EDDN (`no-bgs-factions`). A non-BGS faction in control is not enough: the Pilots' Federation controls Shinrarta Dezhra, which has a normal BGS.
- **Untrusted input:** each line is parsed on its own; a value missing from the mapping tables is counted and the record skipped, never stored as is.
- **Memory:** streamed with `zlib` and `readline`; the decompressed file is tens of GB.
