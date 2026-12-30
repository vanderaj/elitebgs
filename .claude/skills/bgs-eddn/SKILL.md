---
name: bgs-eddn
description: Elite Dangerous background simulation (BGS) domain knowledge and the EDDN feed. Covers EDDN endpoints, message envelope and journal schema, which journal events and fields Elite BGS consumes, faction states, influence, conflicts, ticks, and the enum sources (EDCD FDevIDs). Use when working on eddn_listener or tick_listener, on models or API fields for systems/factions/stations/conflicts, on state/economy/government enums, MCP tool descriptions, or when data looks wrong.
---

# BGS and EDDN

## Authoritative sources (check these; don't rely on memory)

| What | Where |
|---|---|
| EDDN service, schemas, developer rules | https://github.com/EDCD/EDDN: schemas in `schemas/` on the **`live` branch** (that's what the live relay enforces; `master` may be ahead). `docs/Developers.md`, `schemas/README-EDDN-schemas.md`, `schemas/<name>-README.md` |
| Enums: faction states, economies, governments, allegiances, security, happiness, station types | https://github.com/EDCD/FDevIDs (`factionstate.csv`, `economy.csv`, `government.csv`, `systemallegiance.csv`, `security.csv`, `happiness.csv`, ...) |
| Journal event fields (current) | https://github.com/jixxed/ed-journal-schemas: one JSON Schema per event (`schemas/<Event>/<Event>.json`), kept up to date since Odyssey (v31), including fields Frontier never documented. Docs at https://schemas.edomh.nl. **Use this first.** It has no enums by design, so take enum values from FDevIDs |
| Journal Manual (historical) | Frontier's last published manual is v31 (http://hosting.zaonce.net/community/journal/v31/Journal_Manual_v31.pdf). It's old: use it only for background on what an event means, never for current field lists |
| Tick | **`https://tick.edcd.io/`** (Socket.IO 4 server: the `message` event carries the latest tick on connect and each new tick; `GET /api/ticks` returns the full history as `[{ "TIME": ISO8601 }]`), consumed by `tick_listener`. This is the only tick source. The in-house `tick_detector` was removed as unreliable |

Fetch with `gh api repos/EDCD/EDDN/contents/schemas/journal-v1.0.json?ref=live -H "Accept: application/vnd.github.raw"`. EDDN's schema checks the envelope and a few fields (`StarSystem`, `StarPos`, `SystemAddress`, `timestamp`) and allows anything else, so it doesn't describe `Factions`, `Conflicts` or the station fields. The listener's own zod schemas in `eddn_listener/src/eddn/messages.ts` describe every field it reads; check them against EDDN's schema and against recent game journals when the game or EDDN changes.

## EDDN essentials

- **Listener endpoint:** live `tcp://eddn.edcd.io:9500` (ZeroMQ SUB, no TLS, subscribe to `''`). Beta `tcp://beta.eddn.edcd.io:9510` and dev `tcp://dev.eddn.edcd.io:9520` are only up while being tested. The live relay **restarts every Thursday at 07:06 UTC**: reconnect logic must handle this quietly, not page anyone.
- **Payload:** each frame is zlib-deflated JSON: `{ "$schemaRef", "header", "message" }`. Current zeromq (v6) idiom: `const sock = new zmq.Subscriber(); sock.connect(url); sock.subscribe(''); for await (const [frame] of sock) JSON.parse(zlib.inflateSync(frame))`.
- **`header`:** `uploaderID` (obfuscated by the relay; never treat it as identity), `softwareName`, `softwareVersion`, `gameversion`, `gamebuild`, `gatewayTimestamp` (set by the relay, so trust it over the message's `timestamp` for receipt time).
- **Test traffic** uses `$schemaRef` ending in `/test`. Ignore it in production. Accept it only in test mode.
- Elite BGS consumes `https://eddn.edcd.io/schemas/journal/1`, `https://eddn.edcd.io/schemas/approachsettlement/1` and `https://eddn.edcd.io/schemas/fsssignaldiscovered/1` (`JOURNAL_SCHEMAS` in `eddn_listener/src/journal/index.ts`), and `https://eddn.edcd.io/schemas/commodity/3` for markets (`MARKET_SCHEMA`, `src/journal/markets.ts`). Market messages use Companion API field names (`systemName`, `marketId`, `commodities[]` with lower-case `name` symbols); about 60% come from the Companion API with `gameversion` `CAPI-Live-market`, which `isLiveGameVersion` accepts. Those messages often carry no `stationType`, and carriers don't always send `carrierDockingAccess`: markets are stored only for stations the listener already has, which is what keeps carriers out. Outfitting (`https://eddn.edcd.io/schemas/outfitting/2`, which lists module symbols, and `outfitting/3`, on EDDN's master branch since July 2026 and relayed live, which lists `{ id, Name, BuyPrice, BuyMercCoinsPrice }` objects) and shipyards (`shipyard/2`, ship symbols) are stored the same way (`OUTFITTING_SCHEMAS`, `SHIPYARD_SCHEMA`, `src/journal/outfitting.ts`): symbols lower-cased, `outfitting/3` entries with `BuyPrice` 0 and a merc-coin price skipped (pre-engineered "mercgear" modules that reuse a regular module's symbol; `outfitting/2` can't tell them apart). EDDN calls this "all journal events" schema historical and slated for future deprecation, with event-specific schemas taking over. **Watch the EDDN repo** and plan for the replacement schemas covering the events we use.
- We are a **listener only**. If we ever upload, follow `docs/Developers.md` strictly (`https://eddn.edcd.io:4430/upload/`, POST JSON, never retry 400/426, wait at least 1 minute before other retries, `/test` schemas while developing).

## Journal schema (`journal/1`) as it affects us

- Required: `timestamp`, `event` ∈ {`Docked`, `FSDJump`, `Scan`, `Location`, `SAASignalsFound`, `CarrierJump`, `CodexEntry`}, `StarSystem`, `StarPos` [x,y,z], `SystemAddress`.
- `horizons`/`odyssey` booleans may be absent. Absence means unknown, not false.
- Personal data is removed by senders (`Wanted`, fuel/jump details, `Latitude`/`Longitude`, faction `MyReputation`/`HomeSystem`/`HappiestSystem`/`SquadronFaction`, all `*_Localised`). Never rely on those fields, and **never store them** if a sender leaks them.
- **Live vs Legacy galaxy:** `gameversion` ≥ 4 (or `CAPI-Live-*`) is the Live galaxy. 3.8 / `CAPI-Legacy-*` is Legacy, a separate frozen galaxy whose data must not be mixed into Live BGS records. The listener currently only reports legacy messages to Bugsnag. Make sure it also **drops** them.

### Events and fields Elite BGS uses (from `eddn_listener/src/journal/`; the zod schemas in `src/eddn/messages.ts` list every field read)

- **`FSDJump`, `Location`, `CarrierJump`** → system + factions + conflicts:
  - System: `StarSystem`, `SystemAddress`, `StarPos`, `SystemEconomy`, `SystemSecondEconomy`, `SystemGovernment`, `SystemAllegiance`, `SystemSecurity`, `Population`, `SystemFaction{Name, FactionState}`.
  - `Factions[]`: `Name`, `Government`, `Allegiance`, `Influence` (0–1 float), `Happiness`, `FactionState`, `ActiveStates[]`, `PendingStates[]{State, Trend}`, `RecoveringStates[]{State, Trend}`.
  - `Conflicts[]`: `WarType` (war, civilwar, election), `Status` (active, pending, ""), `Faction1`/`Faction2` `{Name, Stake, WonDays}`.
- **`Docked`, `Location` with `Docked: true`** → station: `StationName`, `MarketID` (station key), `StationType`, `StationFaction{Name}`, `StationGovernment`, `StationAllegiance`, `StationEconomy`, `StationEconomies[]`, `StationServices[]`, `DistFromStarLS`.
- **`ApproachSettlement`** (its own schema, `approachsettlement/1`) → the same station update as Docked, for surface settlements and ports nobody docks at: `Name` (as `StationName`), `MarketID`, `StationFaction`, `StationGovernment`, `StationAllegiance`, `StationEconomy`, `StationEconomies[]`, `StationServices[]`. It has **no `StationType` and no `DistFromStarLS`**: the stored values are kept, and a station first seen this way has neither (the API leaves them out) until a Docked message fills them in. Guardian and other ancient sites have no `MarketID` or owner: rejected as `settlement-without-market`. Engineer bases are turned away as `non-bgs-faction-station`.
- **Colonisation (verified 2026-12-22):** EDDN relays no `Colonisation*` journal events, and nothing names a system's architect (dropped: not BGS). A colonised system becomes a BGS system through ordinary FSDJump/Location messages; its stations arrive through Docked and ApproachSettlement once built. **Construction sites** are never stored: Docked or ApproachSettlement with `StationType` `SpaceConstructionDepot`/`PlanetaryConstructionDepot`, government `$government_Megaconstruction;` (owner "Brewer Corporation", names like "Planetary Construction Site: X") or a name starting `$EXT_PANEL_ColonisationShip` are rejected as `construction-site` before the schema check. **MarketID trial (answered 2026-12-24, logging removed):** a finished planetary settlement or port keeps its construction site's MarketID; a finished orbital station gets a new one. Nothing needs either, so sites are only counted. `fsssignaldiscovered` station signals and `dockinggranted` have no owner and are not used.
- **Keys and identity:**
  - **`SystemAddress`** identifies a system, not the name. Systems get renamed; the listener handles name changes at the same coordinates.
  - **`MarketID`** identifies a station.
  - Factions are keyed by name (lower-cased). There is no stable faction ID in the journal.
- Values arrive in the `$` symbol form in some fields (e.g. `$economy_Industrial;`, `$government_Democracy;`, `$SYSTEM_SECURITY_medium;`, `$Faction_HappinessBand2;`). Normalise them with FDevIDs mappings, and keep the raw form only if needed.
- **Scope: classic BGS only until the modernization is finished.** Don't add these fields:
  - Powerplay 2.0 fields (`ControllingPower`, `Powers`, `PowerplayState*`, `PowerplayConflictProgress`): **planned for later**.
  - Colonisation data beyond the above (construction progress, the architect): not BGS.
  - `ThargoidWar`: the war is over, so it's never needed.
  - `Scan`, `SAASignalsFound`, `CodexEntry`: not BGS.

  Design models and the importer so Powerplay and colonisation can be added later without reshaping existing data.

## BGS concepts

- **Tick:** the daily (roughly) BGS update, when influence and states recompute. Data received after a tick but generated before it belongs to the previous period. `time_offset` in the `configs` row rejects messages whose `timestamp` is too far from now. Ticks are stored in the `ticks` table (unique on `time`, written by tick_listener through `saveTicks` in `@elitebgs/db`) and used to bucket history and charts.
- **Influence:** each faction's share in a system. The figures in a system sum to roughly 1. Store them as received and round only for display.
- **States:** a faction can have several `ActiveStates`, plus `PendingStates`/`RecoveringStates` with a `Trend`. `FactionState` is the legacy single "primary" state. The current enum list comes from FDevIDs `factionstate.csv`. `backend/src/fdevids.ts` **is currently missing** `coldwar`, `colonisation`, `historicevent`, `revolution`, `technologicalleap` and `tradewar`, so sync it with FDevIDs and keep it generated, not hand-written.
- **Conflicts:** war, civil war and election between two factions in one system. `Stake` is the asset at risk and `WonDays` the days won. Conflicts are pending → active → over, and the outcome changes control and assets.
- **Controlling faction:** `SystemFaction.Name` controls the system. Changes are history events.
- **Non-BGS factions:** engineer-owned and `Pilots' Federation Local Branch` factions show in messages but don't take part in the BGS. They're filtered via `eddn_listener/src/non-bgs-factions.ts`. Keep this list current as new engineers or non-BGS factions appear.
- **0-influence factions:** the game lists some factions at 0 influence after they've left a system (upstream #234). `#trackJump` leaves them out, so the faction is recorded as having left, except the controlling faction (a new colony's can sit at 0) and factions in a conflict. Migration 0003 cleaned up rows stored before.
- **Expansion (upstream #109, rules from the user):** a faction above 75% influence in Expansion looks for a target in a cube of 20 ly per axis (not a sphere) around the source system: a populated system it isn't in. Most likely: the nearest with fewer than 7 factions it never retreated from; else the nearest 7-faction system (invasion); else the nearest with room it retreated from; else a full one it retreated from. No target is a misfire, and the search repeats out to 30 ly; a second misfire ends expansion from that system. `backend/src/modules/bgs/expansion.ts` (`likelyTarget`) and `GET /expansion-targets`; retreats are the `left` faction history entries.
- **Software trust policy (decided):** **allow every tool** (`whitelisted_software` empty), but **reject versions more than six months old**. The journal format changed recently, and older tools send stale or wrong shapes. This lives in `version_software` (minimum version per `softwareName`), and `blacklisted_software` holds only tools that are known bad. Build the list from real traffic: sample the EDDN feed to collect the active `softwareName`/`softwareVersion` pairs, then find each tool's release from about six months ago (GitHub releases, etc.) and set that as its minimum. Rule (decided 2026-12-20): a tool's minimum is the release that was *current* six months ago, not one *released* more than six months ago. A strict release-date cutoff would block current stable builds that simply haven't had a release lately (EDMC 6.1.2, EDDLite 3.3.0). `softwareName` must match exactly (case-insensitive), so EDMC needs separate `[Windows]` and `[Linux]` entries. Versions are compared with `semver.coerce`, which returns null for date-style versions with leading zeros (e.g. `2026.04.08.1907`). Don't list such tools until the check handles null. The current list is in `packages/db/migrations/0002_default_configs.sql` (a new list goes in a new migration, or by SQL on a running site). Record the date the list was computed. Refresh it periodically (a script under `scripts/` that proposes updates), and confirm changes with the user before they reach production.

## Data quality rules for the listener

1. Validate every message against the vendored schema (Ajv) before any DB work. Reject oversize or invalid ones, with a counted metric rather than a Bugsnag event per message.
2. Drop Legacy-galaxy, `/test`, blacklisted, too-old-software and out-of-window messages before touching the DB.
3. Last write wins by message `timestamp`. Never overwrite newer data with an older message, and keep master and history consistent in one transaction. The listener does this with `inTransaction()` from `@elitebgs/db` (every query made through `queryRunner()` inside it joins automatically); `test/replay.test.ts` has a rollback test.
4. Treat every string as untrusted (names end up in the UI and in MCP output).
5. **No EDDB.** EDDB lookups, `eddb_id` fields and the `eddbId` API filter are gone (migration `backend/migrations/20261220-drop-eddb-id.ts` removes stored values). Do not add them back.
6. Health: `GET /health` on the listener returns 503 after 5 minutes without a message, and the watchdog in `listener.js` reconnects the socket after the same silence (the old Frontier status check is gone). It also reports rejection counts by reason. Expected rejections (old software, fleet carriers, legacy game versions...) are counted as `MessageRejected`, not sent to Bugsnag.

## Seeding from Spansh dumps (planned, after the EDDN changes)

The production DB starts empty and grows to about **20 GB** on disk once the listener runs. To start with a populated galaxy, build an **import tool, committed to the repo** (also for others running their own copy) that streams Spansh's nightly dumps into our schema:

- Systems: https://downloads.spansh.co.uk/galaxy_populated.json.gz
- Stations: https://downloads.spansh.co.uk/galaxy_stations.json.gz
- Factions: https://downloads.spansh.co.uk/factions.json.gz

Build it **only after** the EDDN and schema changes are done, so it targets the final models once. Requirements:
- **Streaming:** gunzip plus a streaming JSON parser; never load a whole file into memory.
- **Bulk upserts:** batched `bulkWrite` keyed by `SystemAddress`, `MarketID` and the lower-cased faction name.
- **Safe re-runs:** idempotent, and it never overwrites newer EDDN-sourced data (compare timestamps).
- **Dry-run mode and progress output.**
- **History:** writes an initial history entry so charts have a starting point.
- **Tests:** a small fixture slice of each file.
- **Downloads:** stored in their own directory, treated as untrusted input, never executed.

## Testing

Record real messages (redacting nothing further, since EDDN has already removed personal data) into `test/fixtures/eddn/`. Cover a renamed system, a carrier jump, a docked `Location`, legacy `gameversion`, pending/recovering states, an election → war conflict progression, a tick boundary, and a non-BGS faction. See `api-tests`.
