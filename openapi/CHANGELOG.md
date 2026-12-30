# Elite BGS API changelog

The API follows [Semantic Versioning](https://semver.org):

- **Patch** (6.0.x): documentation and bug fixes. Requests and responses keep their meaning.
- **Minor** (6.x.0): additions that existing clients can ignore, such as new endpoints, parameters or response fields.
- **Major**: breaking changes. A new major version gets a new path (`/api/ebgs/v7`). Only the major version is in the path.

The full version is `info.version` in the [OpenAPI document](dist/openapi.json), and every response carries it in an `API-Version` header.

## 6.1.0 (in development)

### Changes

6.x has not been released, so this removal doesn't take a new major version.

- The in-game name lists (`/ingameids/all`, `/ingameids/{entity}`) document the `500` any request can get on a server fault.
- Faction history entries (`history` on factions, `faction_history` on systems) no longer carry `systems`, the list of every system the faction was in at the time. It made up 99% of the stored history, and made history for large factions too big to return: a 10-day window for The Dukes of Mikunn came to 1.5 GB and failed with a 500.
- A history list longer than 10,000 entries gets `400` asking for a shorter time window, instead of failing.
- A chart image whose data the list endpoints would refuse (more than 10,000 history entries, for example) gets the same `400`, as documented, instead of a `500`. Chart images also stop sharing one rate-limit quota between every client: each image counts once, against the client's own limit.
- State chart images (`/api/chartgenerator/.../active`, `pending`, `recovering`, `state`, `happiness`) whose `timeMax` is in the past end at `timeMax`. Before, the last state ran on to the time of the request (upstream issue #150).
- History in a time window (`timeMin`, `timeMax`) is in time order, oldest first. Before, it came in whatever order the database returned, which could differ between servers.
- A station's `type` and `distance_from_star`, and `type` in its history, can be missing. Surface settlements and ports are now also stored from the game's approach messages (EDDN's `approachsettlement` schema), which name the owner, government, economies and services but not the type or distance; a station seen only that way has neither until someone docks there.
- `assets` on a system's factions (with `factionDetails=true`) counts the installations a faction is known to own as well as its stations, as its description says. Before, it counted stations only.
- Records no longer carry `__v`, the internal document version of the old MongoDB storage. Elite BGS now stores its data in PostgreSQL; ids keep their 24-hex form, and the ids of existing records are unchanged.

### Additions

- `/health` says whether each service is up (`up`, `unhealthy`, `unreachable` or `not-configured`), with an overall `status`, and when the last EDDN message and tick arrived. The services are checked at most every 30 seconds. Versions, signed-in counts and queue figures stay on the website's admin page.
- Installations carry `controlling_minor_faction_source`: `conflict` when a conflict's stake reported the owner, or `commander` when a logged-in commander set it on the website, choosing one of the factions in the system. The newest report wins, whichever kind it is. Who set it is never shown.
- `/factions`, `/systems`, `/stations` and `/installations` take `limit` (10, 25 or 50; default 10) for the number of results per page. A page larger than 10 can't be combined with history (`timeMin`, `timeMax`, `count`), `systemDetails` or `factionDetails`, and gets `400`.
- `/stations` takes `sort` (`name`, `type`, `owner` or `distance`) and `order` (`asc` or `desc`). `type` puts orbital stations first, then planetary ports, then settlements; stations with the same value come by name, and missing owners and distances come last.
- `/factions`, `/systems` and the faction and system chart images take `carryForward=true`: with a time window, each history list starts with the last entry recorded before it, one per faction in each system (and one for the system itself), so the value at the window's start is known even when nothing changed early in it. A carried entry keeps its own `updated_at`, before `timeMin`. It has no effect with `count`.
- `/installations` (`id`, `name`, `system`, `systemId`, `faction`, `factionId`) lists installations: orbital assets you can't dock at, which factions fight wars and elections over like stations. Elite BGS learns them from signal scans and conflict stakes reported to EDDN. Each says whether a signal scan has confirmed it (`identified`), and its owner when a conflict has named one.
- A conflict side (`conflicts` on systems, and each faction's `conflicts` in a system) carries `installation_id` when its stake is a known installation rather than a station.
- `/stations` takes `faction` (name, ignoring case) and `factionId` to find the stations a faction controls. `factionId` takes the place of `faction` when both are given (upstream issue #375).
- `/factions`, `/systems` and `/stations` take `contains` (at least 3 characters) to find names with that text anywhere in them, ignoring case: `hive` finds "The Hive". It combines with `name`, `beginsWith` and the other filters (upstream issue #239).
- `/expansion-targets` (`system` or `systemId`, optional `faction` or `factionId`, defaulting to the controlling faction) lists the populated systems a faction could expand to from a system, nearest first, within a 20 ly cube and then a 30 ly cube after a misfire, and picks the most likely target. Each target says how many factions it has, whether expanding there is an invasion, and whether the faction retreated from it before (upstream issue #109).
- Systems carry `powerplay`: the controlling power, the powers present, the PowerPlay state (`exploited`, `fortified`, `stronghold` or `unoccupied`), control progress, reinforcement and undermining, each power's acquisition progress in an unoccupied system, and when these were reported. Current values only: PowerPlay changes weekly and its history isn't kept. Left out for a system no PowerPlay report has reached.
- `/powerplay/boom-acquisitions` and `/powerplay/boom-reinforcements` (`power`, required) list the systems in a Boom that a power could acquire (unoccupied, within 20 ly of one of its Fortified systems or 30 ly of a Stronghold, with the nearest one, each power's progress and whether the system is contested) or should reinforce (Exploited, then Fortified, then Stronghold). A system is in a Boom when its controlling faction has Boom active and nothing else but Expansion and Civil Liberty. Both carry `cycleStart`, when the current PowerPlay week began.
- Markets (tag `Markets`), from each station's latest market reported to EDDN in the last 30 days (no history; fleet carriers and construction sites are left out):
  - `/markets/commodities` lists the commodities, with their display names, categories and whether they are rare.
  - `/markets/stats` (`commodity`, required) gives the quartiles of a commodity's price and quantity over the markets that buy it (`side=demand`) or sell it (`side=supply`), grouped by `groupBy`: `security`, `government`, `economy`, `state` (the owner's active states when the market was seen), `stationType` or `origin` (`colonised` or `original`).
  - `/markets` (`commodity`, required) lists the stations that buy or sell it, best price first, or by distance from `nearSystem` (within `maxDistance`, default 50 ly), quantity or report time. Each carries its price, quantity, brackets, the owner's states and the system's security, government and population when the market was seen.
  - Both filter by `maxAge` (days, default 7), `economy` with `minStrength`, `state`, `government`, `security`, `stationType`, `origin`, `minPopulation` and `maxPopulation`.
  - Groups by `security` come `low`, `medium`, `high`, then `none`; other groups alphabetically.
- `/markets/black-markets` lists the stations with a black market whose latest market report matches the market filters (plus `nearSystem`, `maxDistance` and `sort`: `distance`, `updated` or `arrival`), each with `prohibited`, the commodities its market reported as illegal there, when the report said. `illegal` (a commodity's name or symbol) keeps only the stations where it is illegal, and adds `commodity` and `average_price`, the median galactic average price markets list for it. EDDN carries no black market prices.
- `/markets/station?id=` gives one station's latest market: each commodity it buys or sells with its prices, stock and demand (and, when the report gave them, the galactic average price, supply and demand levels and flags), and the goods illegal there. `404` when none was reported in the last 30 days.
- Outfitting and shipyards (tags `Outfitting` and `Shipyards`), from each station's latest report to EDDN in the last 30 days (no history):
  - `/outfitting/modules` and `/shipyards/ships` list what stations can sell, by symbol, with display names (`5A Frame Shift Drive`, `2F Pulse Laser (Gimballed)`, `Sidewinder Lightweight Alloy`) and, for modules, category, mount, guidance, class and rating.
  - `/outfitting` (`module`, 1 to 10 symbols) and `/shipyards` (`ship`, likewise) list the stations that sell every one, newest report first, or by distance from `nearSystem` (within `maxDistance`), or by distance from the star (`sort=arrival`). Each carries the owner's states and the system's security, government and population when the station was reported.
  - `/outfitting/stats` and `/shipyards/stats` count, in groups (`groupBy`, as for markets), the stations that reported and those that sell every one.
  - All of these take the market filters. An unknown symbol gets `400`.
  - `/outfitting/station` and `/shipyards/station` (`id`, a station id) list everything one station sold when last reported, or `404` when it has no report.
- With `factionDetails=true`, each faction in a system's `factions` list carries `assets`: how many of the system's stations, ports, settlements and installations it controls, of those Elite BGS has seen.
- When a faction leaves a system, its history there ends with an entry marked `left: true`, with influence 0, state `none` and no states. Databases moved from MongoDB get these entries for the past from the migration tool (`tools/mongo-to-postgres`).

- Chart images (`/api/chartgenerator/...`) take `format=svg` for an SVG instead of the default PNG. Charts are now drawn on the server with Apache ECharts, the same charts as the website, instead of by a Highcharts export server. PNGs are 2400 pixels wide and every chart carries a title with the name, the chart and the time window, so the images look different, but they plot the same data. A chart shows at most 50 systems (or factions), those with the highest latest influence. When too many images are being drawn at once, the answer is `503`.
- The served OpenAPI document (`/api/ebgs/v6/openapi.json` and `/docs`) names the installation's own address as its server, so "Try it out" calls the site you are on.

## 6.0.0 (in development)

The first version of this fork. It changes the original Elite BGS API (v5) incompatibly, and v5 is not served.

### Breaking changes

- The API moves from `/api/ebgs/v5` to `/api/ebgs/v6`. Requests to `/api/ebgs/v5/...` get `410 Gone`.
- The OpenAPI 3.1 document is at `/api/ebgs/v6/openapi.json`, with a browsable reference at `/api/ebgs/v6/docs`. The Swagger 2 `api-docs.json` is gone.
- EDDB has shut down: the `eddbId` filter and the `eddb_id` field are removed from factions, systems and stations.
- Query parameters are checked against the OpenAPI document. A known parameter with an invalid value gets `400` (it used to give `500` or be ignored), and so do invalid combinations. Unknown parameters are still ignored. `count` is capped at 100.
- Unknown `/ingameids` entities and charts with no data get `404`.
- `5xx` responses carry only a generic message.
- Each client IP has a per-minute request quota. Responses carry `RateLimit` and `RateLimit-Policy` headers (IETF draft 8), and `429` with `Retry-After` when the quota is used up.

### Fixes

- Factions: the `systemId` filter matched on the system name; `influenceLT` on its own was treated as greater-than; state and influence filters overwrote each other; filtering a system in history failed.
- Systems: `factionAllegiance` and `factionGovernment` never matched; influence bounds could be met by different factions; `factionControl` ignored `factionId`; the sphere search had a wrong x bound; internal helper fields appeared in responses; repeated `economy`, `security` or `state` parameters failed.
- History with `count` returns the latest entries, in a stable order.
- A faction's `faction_details` presence is `null`, not the whole list, when the records disagree.
- Requests no longer hang when the cache (Redis) is unavailable.
- Ticks: `timeMin` and `timeMax` select by when the tick happened, not when it was recorded (ticks loaded after an outage all matched recent windows), and responses no longer include the internal `__v` field.

### Data

- Systems with no background simulation (no factions, or prison megaship systems) are not recorded.
- Station services use the keys the game sends today. Since Law & Disorder, the Record Cleaner (which replaced Interstellar Factors) is `UnderworldContact`, where it used to be `facilitator`.
- History entries imported from Spansh's galaxy dump have `updated_by: "Spansh"`.
- `/ingameids` names the Law & Disorder security levels (`$galaxy_map_security_{high,medium,low}_criminal;`: High, Medium and Low Criminal), Dodec and Ocellus starports, settlements (`onfootsettlement`) and the carrier economy (`$economy_carrier;`: Private Enterprise).

### Added

- `API-Version` response header.
- Any origin may call the API (CORS); the rate limit headers and `API-Version` are readable from browsers.
