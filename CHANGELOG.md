# Changelog

Changes to the Elite BGS application, by release. The application follows [Semantic Versioning](https://semver.org) and its version is in every `package.json`.

The public API has a version of its own (`info.version` in the OpenAPI document, sent in every response's `API-Version` header). Its changes are listed in detail in [`openapi/CHANGELOG.md`](openapi/CHANGELOG.md); this file only summarises them.

Each entry links the pull request that made the change. Entries are grouped by topic, then by service.

## 9.0.0 (unreleased): the EDCD Edition

The first release from [vanderaj/elitebgs](https://github.com/vanderaj/elitebgs), after the original project stopped being maintained. Nearly everything has been rebuilt: current Node and libraries, PostgreSQL instead of MongoDB, a new Vue 3 website, a documented public API, systemd deployment, and strict TypeScript throughout.

### Highlights

- **PostgreSQL** replaces MongoDB, with a tool that moves an existing site across and keeps every record's id ([#25](https://github.com/vanderaj/elitebgs/pull/25)).
- **A new website** in Vue 3, Vuetify 4 and TypeScript, accessible to WCAG 2.2 AA in light and dark themes, with every page of the old site ported ([#9](https://github.com/vanderaj/elitebgs/pull/9)–[#13](https://github.com/vanderaj/elitebgs/pull/13), [#17](https://github.com/vanderaj/elitebgs/pull/17)).
- **API v6** with an OpenAPI 3.1 specification, request validation, rate limits and CORS ([#7](https://github.com/vanderaj/elitebgs/pull/7), [#8](https://github.com/vanderaj/elitebgs/pull/8)).
- **Charts drawn with Apache ECharts** on the website and in chart images, instead of Highcharts and its export server ([#13](https://github.com/vanderaj/elitebgs/pull/13), [#14](https://github.com/vanderaj/elitebgs/pull/14)).
- **Seeding from Spansh:** a new installation can be filled from Spansh's galaxy dump ([#8](https://github.com/vanderaj/elitebgs/pull/8)).
- **systemd and nginx** replace pm2 ([#15](https://github.com/vanderaj/elitebgs/pull/15), [#16](https://github.com/vanderaj/elitebgs/pull/16)).
- **EDDB support is removed**, because EDDB has shut down ([#3](https://github.com/vanderaj/elitebgs/pull/3)).
- **An MCP server** gives AI assistants the public API as read-only tools, at `/mcp` ([#91](https://github.com/vanderaj/elitebgs/pull/91)).

### Security

Details of these issues are deliberately left out.

- An authorization flaw let a signed-in user reach administrator functions. It was reported privately to the original project ([#1](https://github.com/vanderaj/elitebgs/pull/1)).
- Server secrets could end up in the website's JavaScript bundle. Only public `VUE_APP_*` settings reach the browser now, and CI fails a build that contains a server secret name. Installations that followed the old setup guide should rotate their credentials ([#1](https://github.com/vanderaj/elitebgs/pull/1)).
- A page on another site could make changes to a signed-in user's account (cross-site request forgery). The session cookie is now `SameSite=Lax`, `httpOnly` and `Secure` over HTTPS, and the backend accepts only JSON bodies ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#12](https://github.com/vanderaj/elitebgs/pull/12)).
- Account routes could be made to hang, crash or use excessive CPU with crafted input ([#1](https://github.com/vanderaj/elitebgs/pull/1)).
- Client addresses could be spoofed through a forwarding header, defeating per-client limits. The backend now trusts only the configured proxy ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#2](https://github.com/vanderaj/elitebgs/pull/2)).
- Logging in now starts a new session, which closes a session-fixation weakness ([#2](https://github.com/vanderaj/elitebgs/pull/2)).
- Login, account, admin and API routes are rate limited per client ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#7](https://github.com/vanderaj/elitebgs/pull/7)).
- The guild bot's endpoint accepted unauthenticated requests from any network. It now needs a shared secret, checks its input, is rate limited, listens on localhost only, and can't mention anyone in what it posts ([#5](https://github.com/vanderaj/elitebgs/pull/5)).
- Crash reports could carry session cookies and secrets. All services now redact them, and the EDDN uploader id too ([#10](https://github.com/vanderaj/elitebgs/pull/10), [#36](https://github.com/vanderaj/elitebgs/pull/36)).
- Banned accounts weren't actually restricted, and a deleted account's sessions stayed valid. Both are fixed ([#12](https://github.com/vanderaj/elitebgs/pull/12)).
- A crafted request for a chart image could take the whole backend down. Image conversion now runs in a separate, limited process ([#14](https://github.com/vanderaj/elitebgs/pull/14)).
- The website loaded fonts and scripts from third-party CDNs without integrity checks. Everything is now bundled, and nginx sends a strict Content Security Policy and security headers ([#9](https://github.com/vanderaj/elitebgs/pull/9), [#15](https://github.com/vanderaj/elitebgs/pull/15)).
- Every service and the development proxy listened on all network interfaces. They now listen on localhost unless configured otherwise ([#3](https://github.com/vanderaj/elitebgs/pull/3)–[#5](https://github.com/vanderaj/elitebgs/pull/5), [#15](https://github.com/vanderaj/elitebgs/pull/15), [#24](https://github.com/vanderaj/elitebgs/pull/24)).
- Another site could sign a visitor in to an account of its choosing. Logins are now tied to the browser that started them ([#42](https://github.com/vanderaj/elitebgs/pull/42)).
- One-time login codes could be written to the service logs and crash reports ([#42](https://github.com/vanderaj/elitebgs/pull/42)).
- A session could outlive its logout when another request was in progress at the same moment ([#42](https://github.com/vanderaj/elitebgs/pull/42)).
- A crafted message on the EDDN feed could exhaust the listener's memory ([#42](https://github.com/vanderaj/elitebgs/pull/42)).
- Cross-site request forgery protection no longer rests on the cookie alone: account and admin routes accept changes only from the site itself, as checked by the browser's own request headers, and only as JSON. Another site could log users out; logging out is now a POST. Over HTTPS the session cookie is always Secure and carries a `__Host-` or `__Secure-` prefix, and the account routes send no CORS headers ([#73](https://github.com/vanderaj/elitebgs/pull/73)).
- Production error responses no longer include internal error messages ([#7](https://github.com/vanderaj/elitebgs/pull/7)).
- A dependency fetched from a personal git fork is replaced by its npm release ([#1](https://github.com/vanderaj/elitebgs/pull/1)).
- Dependencies are current, and `npm audit` reports no vulnerabilities. It blocks CI, alongside gitleaks and CodeQL ([#1](https://github.com/vanderaj/elitebgs/pull/1)–[#5](https://github.com/vanderaj/elitebgs/pull/5), [#17](https://github.com/vanderaj/elitebgs/pull/17), [#26](https://github.com/vanderaj/elitebgs/pull/26)).
- A `SECURITY.md` describes supported versions and private vulnerability reporting ([#8](https://github.com/vanderaj/elitebgs/pull/8)).
- Tests check who may use every account and admin route: a new route fails them until it says who may use it. Account data stays with its owner, admin data with administrators, and the public API and MCP server carry none ([#94](https://github.com/vanderaj/elitebgs/pull/94)).

### Resilience and operations

- Services check their database and pending migrations at start-up. On failure they exit, so systemd retries; before, they logged the problem and carried on ([#34](https://github.com/vanderaj/elitebgs/pull/34)).
- Services shut down cleanly on `SIGTERM`, which systemd sends: they stop taking work, finish what's in progress, then close their connections ([#34](https://github.com/vanderaj/elitebgs/pull/34)).
- An unexpected error is logged, reported, and ends the process cleanly so systemd starts a fresh one ([#36](https://github.com/vanderaj/elitebgs/pull/36)).
- Bugsnag gets faults only: client errors (a bad parameter, nothing found, a refused request), which every service answers and logs, are no longer reported, so bad requests can't flood it ([#92](https://github.com/vanderaj/elitebgs/pull/92)).
- Logs are structured JSON (pino), one line per event, with levels and context, and secrets redacted. The backend's access log records every request; before, it missed most of them ([#36](https://github.com/vanderaj/elitebgs/pull/36)).
- Every service has a `GET /health` endpoint for monitoring and deploys ([#3](https://github.com/vanderaj/elitebgs/pull/3)–[#5](https://github.com/vanderaj/elitebgs/pull/5), [#15](https://github.com/vanderaj/elitebgs/pull/15)).
- Redis is optional and off by default. If it goes down, requests carry on without the cache; before, they hung ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#2](https://github.com/vanderaj/elitebgs/pull/2), [#28](https://github.com/vanderaj/elitebgs/pull/28)).
- The docs say that, with Redis on, new data can take up to `REDIS_CACHE_TTL` seconds (default 300) to appear on the site and in the API ([#76](https://github.com/vanderaj/elitebgs/pull/76)).
- Calls between services have timeouts ([#2](https://github.com/vanderaj/elitebgs/pull/2)).

### Configuration

- Settings come from the environment, checked at start-up; a missing setting is named, never its value. `secrets.js` is gone. systemd credentials are supported, and `.env.example` documents every variable ([#1](https://github.com/vanderaj/elitebgs/pull/1)).
- `PUBLIC_URL` sets the site's address, which may include a path ([#14](https://github.com/vanderaj/elitebgs/pull/14), [#16](https://github.com/vanderaj/elitebgs/pull/16)).
- New settings: `API_RATE_LIMIT`, `ACCOUNT_RATE_LIMIT`, `TRUST_PROXY`, `GUILD_BOT_SECRET`, `LOG_LEVEL`, `EDDN_RELAY`, `EDDN_CONCURRENCY` and `EDDN_QUEUE_LIMIT`.

### Data storage

- PostgreSQL replaces MongoDB. Each kind of data has a current-state table and an append-only history table. Records keep their 24-character ids, so links and API clients keep working. `tools/mongo-to-postgres` moves an existing site. The move followed a benchmark on a copy of the development database, which found PostgreSQL faster than MongoDB: every API read query once warm (The Dark Wheel with 30 days of history in 35 ms against 76 ms), and about 3 times as many listener writes a second one at a time, 5 to 6 times as many with 8 at once ([#25](https://github.com/vanderaj/elitebgs/pull/25), [#88](https://github.com/vanderaj/elitebgs/pull/88)).
- Filtered queries run in under a second without a cache; one example went from 7.5 s to 0.3 s ([#25](https://github.com/vanderaj/elitebgs/pull/25)).
- Faction history no longer repeats each faction's whole system list, which had made up 99% of stored history. When a faction leaves a system, a `left` entry is written instead ([#14](https://github.com/vanderaj/elitebgs/pull/14)).
- Faction, system and station names and ids are unique, so messages arriving at the same time can't create duplicates ([#8](https://github.com/vanderaj/elitebgs/pull/8)).
- Systems store their current PowerPlay values: controlling power, powers present, PowerPlay state, control progress, reinforcement, undermining and acquisition progress. They change once a week (Thursday 07:00 UTC), so only the latest values are kept, with no history ([#75](https://github.com/vanderaj/elitebgs/pull/75)).
- A user's PowerPlay pledge is stored with their account ([#77](https://github.com/vanderaj/elitebgs/pull/77)).
- Installations (orbital installations such as listening posts and relay stations) have a table of their own. They can be the stake in a war or election, and nothing else records them. Conflict sides link the installation at stake when it is known ([#82](https://github.com/vanderaj/elitebgs/pull/82)).
- A user's squadron factions (a primary faction and up to ten more supported, up to ten enemies) are stored with their account ([#87](https://github.com/vanderaj/elitebgs/pull/87)).
- Station markets are stored: each station's latest prices, demand and stock, with the owner's states and the system's security, government and population when the market was seen. A newer market replaces the old one; there is no market history, and a market nobody has reported for 30 days is deleted. Commodity names come from EDCD's FDevIDs ([#95](https://github.com/vanderaj/elitebgs/pull/95)).
- Station outfitting and shipyards are stored: the modules and ships each station sells, as of its latest report, with the same snapshot of the owner's states and the system as markets. A newer report replaces the old one, with no history, and one nobody has reported for 30 days is deleted. Module and ship names come from EDCD's FDevIDs ([#98](https://github.com/vanderaj/elitebgs/pull/98)).

### API

See [`openapi/CHANGELOG.md`](openapi/CHANGELOG.md) for the full list.

- `/stations` can find the stations a faction controls, by its name or id (upstream #375, [#45](https://github.com/vanderaj/elitebgs/pull/45)).
- `/factions`, `/systems` and `/stations` take `contains` to find names with the text anywhere in them, ignoring case (upstream #239, [#46](https://github.com/vanderaj/elitebgs/pull/46)).
- `/expansion-targets` lists where a faction could expand to from a system (20 ly cube, then 30 ly after a misfire) and picks the most likely target (upstream #109, [#47](https://github.com/vanderaj/elitebgs/pull/47)).
- **v6** at `/api/ebgs/v6`, described by an OpenAPI 3.1 document. Swagger UI is at `/api/ebgs/v6/docs`, and `/api/ebgs/v5` answers `410 Gone` ([#7](https://github.com/vanderaj/elitebgs/pull/7), [#8](https://github.com/vanderaj/elitebgs/pull/8)).
- Query strings are validated: a bad parameter gets a `400` naming it, instead of a `500` or being ignored ([#7](https://github.com/vanderaj/elitebgs/pull/7)).
- Many filter bugs are fixed, for example influence and state filters that overwrote each other, and filters that never matched ([#7](https://github.com/vanderaj/elitebgs/pull/7)).
- The tick list filters on the tick's time, not when it was recorded ([#10](https://github.com/vanderaj/elitebgs/pull/10)).
- History lists are capped at 10,000 entries, come oldest first, and no longer carry faction system lists or the internal `__v` field ([#14](https://github.com/vanderaj/elitebgs/pull/14), [#23](https://github.com/vanderaj/elitebgs/pull/23), [#25](https://github.com/vanderaj/elitebgs/pull/25)).
- Chart images are drawn with ECharts, as PNG or SVG (`format=svg`) ([#14](https://github.com/vanderaj/elitebgs/pull/14)).
- A station's `type` and `distance_from_star` can be missing, for a settlement only seen on approach so far ([#59](https://github.com/vanderaj/elitebgs/pull/59)).
- Systems carry a `powerplay` object with their PowerPlay values and when they were reported ([#75](https://github.com/vanderaj/elitebgs/pull/75)).
- `/powerplay/boom-acquisitions` and `/powerplay/boom-reinforcements` list, for a power, the systems in a Boom it could acquire (unoccupied, within 20 ly of one of its Fortified systems or 30 ly of a Stronghold) or should reinforce (Exploited first, then Fortified, then Stronghold) ([#77](https://github.com/vanderaj/elitebgs/pull/77)).
- The `eddbId` parameter is removed ([#3](https://github.com/vanderaj/elitebgs/pull/3)).
- `/installations` lists the installations in a system or owned by a faction, and conflict sides carry an `installation_id` when the stake is a known installation ([#82](https://github.com/vanderaj/elitebgs/pull/82)).
- A system's factions count the installations they are known to own among their `assets`, which decide whether a conflict can start ([#83](https://github.com/vanderaj/elitebgs/pull/83)).
- `/factions`, `/systems` and chart images take `carryForward=true`, which starts a time window's history with the last entry recorded before it, so lines and tables begin at the window's start. API 6.1.0 ([#90](https://github.com/vanderaj/elitebgs/pull/90)).
- `/factions`, `/systems`, `/stations` and `/installations` take `limit` (10, 25 or 50 results a page; above 10 not together with history or details), and `/stations` takes `sort` (name, type, owner or distance) and `order` ([#93](https://github.com/vanderaj/elitebgs/pull/93)).
- `/health` says whether each service is up and when the last EDDN message and tick arrived, without the admin page's details; installations carry `controlling_minor_faction_source` (`conflict` or `commander`). The spec now lists exactly the routes the server serves, checked by a test, and documents the `500` of the in-game name lists ([#94](https://github.com/vanderaj/elitebgs/pull/94)).
- `/markets/stats`, `/markets` and `/markets/commodities` compare a commodity's prices and quantities across groups of stations (by security, government, economy, owner state, station type or colonised against original), list the best stations to sell or buy it, optionally near a system, and list the commodities. Both filter by any of those, plus population and how recently the market was seen ([#96](https://github.com/vanderaj/elitebgs/pull/96)).
- `/markets/black-markets` lists the stations with a black market whose latest market report matches the market filters, newest first, nearest a system or nearest the star, with the goods their market reported as illegal there. `illegal` keeps only the stations where a commodity is illegal and adds its galactic average price as a guide: EDDN carries no black market prices ([#100](https://github.com/vanderaj/elitebgs/pull/100)).
- `/outfitting` and `/shipyards` find the stations whose latest report sells every module or ship asked about, newest first or nearest a system; their `/stats` count how many stations in each group sell them, with the same groups and filters as markets; `/outfitting/modules` and `/shipyards/ships` list what can be asked for, with display names such as "5A Frame Shift Drive"; and `/outfitting/station` and `/shipyards/station` list what one station sells. Groups by security now come low, medium, high, then none, for markets too ([#99](https://github.com/vanderaj/elitebgs/pull/99)).
- `/markets/station` gives one station's latest market: what it buys and sells, at what prices and quantities, and the goods illegal there ([#103](https://github.com/vanderaj/elitebgs/pull/103)).

### Website (frontend)

- Rewritten in Vue 3, Vite, Vuetify 4, Pinia and strict TypeScript, with an API client generated from the OpenAPI document ([#9](https://github.com/vanderaj/elitebgs/pull/9)).
- Ported pages:
  - About, Guide, legal pages, API overview and Tick ([#10](https://github.com/vanderaj/elitebgs/pull/10));
  - system, faction and station search and detail pages ([#11](https://github.com/vanderaj/elitebgs/pull/11));
  - the home dashboard, profile and admin pages ([#12](https://github.com/vanderaj/elitebgs/pull/12)).
- History charts on system, faction and home pages, each with a data table as a text alternative ([#13](https://github.com/vanderaj/elitebgs/pull/13)).
- Accessible to WCAG 2.2 AA in both themes: contrast-checked palettes, keyboard navigation, a skip link, focus handling and reduced motion. Checked by automated tests on every route ([#9](https://github.com/vanderaj/elitebgs/pull/9)–[#13](https://github.com/vanderaj/elitebgs/pull/13)).
- Field help: every field and column has an information button that says what it shows, working on touch screens and from the keyboard, with a link to a new "BGS terms" section of the Guide that explains influence, states, conflicts, ticks and the rest. On narrow screens, where tables show rows as cards, one "About these columns" button explains each table's columns ([#60](https://github.com/vanderaj/elitebgs/pull/60)).
- Easier to find things without logging in: the top bar links to the Systems, Factions and Stations searches (in the More menu on narrow screens), and the home page searches all three at once, showing the first matches of each as you type. The home search waits for a pause in typing, cancels a search that typing overtakes, needs 2 characters and says so if the API's rate limit is reached ([#61](https://github.com/vanderaj/elitebgs/pull/61)).
- The state colours above a presence table filter it: select one or more kinds to show only the rows with states of each. The active, pending and recovering state columns sort, grouping rows with the same states. Happiness, which matters little to the BGS now, shows only on system pages. The Guide's BGS terms cover how conflicts start and end, security and smuggling, with the Law & Disorder names ([#61](https://github.com/vanderaj/elitebgs/pull/61)).
- Text fields no longer draw the site's focus outline over Vuetify's own focus underline, and field help stays beside its column's label ([#61](https://github.com/vanderaj/elitebgs/pull/61)).
- History reads tick by tick: the influence table on a system's page has a row per tick with a column per faction (each value with its change, and ticks with no update marked), and on a faction's page a row per system (start, lowest, highest, latest and change) that opens to its ticks. History tables show every row instead of pages, a button downloads every recorded change as CSV, and the charts' time axis spans the whole period chosen, here and in chart images, with the status saying when the records start ([#62](https://github.com/vanderaj/elitebgs/pull/62)).
- History charts and their tick tables start each line with the last value recorded before the period, so a system nobody visited early in the period no longer starts partway through, and a faction's summary starts from its value at the start of the period ([#90](https://github.com/vanderaj/elitebgs/pull/90)).
- Presence tables warn of what influence is close to setting off: Expansion over 75%, a coup over 60% without control, Retreat under 2.5%, and on a system's page two factions above 7% within 2 points of each other (conflict risk). The filter finds rows by warning. History charts of a faction in many systems show its 10 systems with the highest influence at first, with Top 25 and All to see more; the tables keep every row, and chart images rank their systems the same way ([#63](https://github.com/vanderaj/elitebgs/pull/63)).
- Monitoring a faction or system saves it again: the website sent the id in a form the backend read as no id, and the backend answered success anyway. The backend now answers failure for a request that names no id. The Factions and Systems search pages link to what you monitor ([#64](https://github.com/vanderaj/elitebgs/pull/64)).
- The About page names the projects behind Elite BGS as text links, each with what it does, instead of their logos, and the contact cards use the site's own icons; the logos and two unused images are deleted. ECharts, the icons and the typeface are credited with their licences ([#65](https://github.com/vanderaj/elitebgs/pull/65)).
- Buttons that link from within page text, such as the About page's Guide button, keep their own colours instead of the text-link blue and underline, which was hard to read on orange ([#66](https://github.com/vanderaj/elitebgs/pull/66)).
- Detail pages open with a grid of summary cards (government, allegiance, economy, security, population, state, controlling faction and more), each with an icon, two to a row on a phone. Presence tables show a bar under each influence. The links to other sites use the site's link colour ([#67](https://github.com/vanderaj/elitebgs/pull/67)).
- The home page shows signed-in users what changed since the last tick for the factions and systems they monitor: influence moves, new pending states, conflicts with each side's days won, and influence warnings, with a count of how many of their systems have been visited since the tick ([#68](https://github.com/vanderaj/elitebgs/pull/68)). Conflict-risk warnings now need at least one of the two factions to own an asset in the system; systems fetched with `factionDetails=true` give each faction's `assets`, the stations it controls there ([#68](https://github.com/vanderaj/elitebgs/pull/68)).
- A calmer top bar, the page's own colour with a thin border, shows the site's name beside the logo again on wide screens (both one link home), marks the current page with an orange underline and shows an overdue tick in the warning colour. State chips and the state key show each kind's icon as well as its colour. Pages, tables, charts and the home page's tick summary show grey outlines of what is loading ([#69](https://github.com/vanderaj/elitebgs/pull/69)).
- Presence tables draw each influence as a sparkline of its course over the history charts' period, from the history those charts already load, instead of a bar ([#70](https://github.com/vanderaj/elitebgs/pull/70)).
- The stations page has an `Owned by` box to list the stations and settlements a faction controls, combined with the name search and kept in the address. A faction's page lists its stations, a page at a time, with a link to that search ([#71](https://github.com/vanderaj/elitebgs/pull/71)).
- A monitored faction's systems can be hidden from its tables, charts, conflicts and Since the last tick, on the home page and its own page: hide all and keep a few, or hide some, and show them again for a while. Systems it expands into show until hidden ([#72](https://github.com/vanderaj/elitebgs/pull/72)).
- Hovering over a state chip, or the State card on a system or station page, gives a short hint on how to extend or end that state, summarised from Cmdr Purrfect's BGS guide; the Guide lists every state's hints in a table ([#74](https://github.com/vanderaj/elitebgs/pull/74)).
- A system's page has a PowerPlay card: the controlling power and its state, reinforcement and undermining, or each power's acquisition progress in an unoccupied system, with a note when the values predate this week's cycle. Every faction, system and conflict table now has its own accessible name ([#75](https://github.com/vanderaj/elitebgs/pull/75)).
- PowerPlay pledges: choose a power under **Pledge to Power** on the profile page, and the home page offers **Boom Acquisitions** and **Boom Reinforcements**, lists of that power's systems in a Boom (the controlling faction in Boom, with nothing else active but Expansion or Civil Liberty), where trade and mining earn the most control points. Anyone can open the lists for any power, and the Guide explains them ([#77](https://github.com/vanderaj/elitebgs/pull/77)).
- A copy button beside every faction, system and station name copies it to the clipboard, for the game's galaxy map or other sites. It shows when the pointer is over the name or it has keyboard focus, and always on touch screens; a message confirms the copy ([#79](https://github.com/vanderaj/elitebgs/pull/79)).
- The About and legal pages are rewritten in the third person, without personal details, and the privacy policy describes what the site actually stores ([#10](https://github.com/vanderaj/elitebgs/pull/10)).
- Law & Disorder names: anarchy factions show as Criminal, and the new security levels and station types are named ([#11](https://github.com/vanderaj/elitebgs/pull/11), [#14](https://github.com/vanderaj/elitebgs/pull/14)).
- The site can be served under a path of a shared domain ([#16](https://github.com/vanderaj/elitebgs/pull/16)).
- Search boxes find names with the typed text anywhere in them from three characters, so `hive` finds The Hive (upstream #239, [#46](https://github.com/vanderaj/elitebgs/pull/46)).
- System pages have an Expansion targets panel for the controlling faction (upstream #109, [#47](https://github.com/vanderaj/elitebgs/pull/47)).
- System pages link to EDSM, Inara and Spansh by id64, station pages to Inara and Spansh by market ID, and faction pages to Inara, replacing the old EDDB links (upstream #373, [#49](https://github.com/vanderaj/elitebgs/pull/49)).
- The tick time in the toolbar warns, in words and with an icon, when there has been no tick for 24 hours, and the tick page explains the delay. Open pages check for a new tick every 10 minutes (upstream #295, [#50](https://github.com/vanderaj/elitebgs/pull/50)).
- Faction states are grouped into kinds (conflict, influence, economic, security, events, other): state chips are coloured and ordered by kind, with a colour key, and screen readers hear the kind. Every colour is contrast-checked in both themes (upstream #123 and #222, [#51](https://github.com/vanderaj/elitebgs/pull/51)).
- History charts take a custom period between two dates, typed or picked, besides 7, 10 and 30 days. Charts for a period in the past end at its end (upstream #220, [#52](https://github.com/vanderaj/elitebgs/pull/52)).
- Conflicts say when their data was last updated: a column in a faction's conflicts table, a line on each of a system's conflict cards (upstream #181, [#53](https://github.com/vanderaj/elitebgs/pull/53)).
- A faction's systems table shows what the last tick did to its influence in each system, sortable, so you can see where it is trending up or down (upstream #145, [#54](https://github.com/vanderaj/elitebgs/pull/54)).
- A system's factions table shows each faction's government and allegiance, and its filter matches them (upstream #65, [#55](https://github.com/vanderaj/elitebgs/pull/55)).
- A search overtaken by a newer one, or by leaving the page, is cancelled rather than left running; the account page's add box no longer shows an old search's results after it is cleared. The code uses Vue 3.5's props destructuring, function declarations and stricter lint rules ([#57](https://github.com/vanderaj/elitebgs/pull/57)).
- Route names and params are checked when the site is built (typed routes from Vue Router 5) ([#58](https://github.com/vanderaj/elitebgs/pull/58)).
- A system's page lists its stations and installations, each with its owner, and a conflict's stake says when it is an installation ([#82](https://github.com/vanderaj/elitebgs/pull/82)).
- The conflict risk warning says whether a war or an election is likely, from the two factions' ethos (an Ethos entry in the Guide explains it, after Cmdr Purrfect's BGS guide). Conflict cards show the asset each side would lose and what kind it is: a station type, settlement or installation, and conflict types read Civil War rather than Civilwar. Factions named after their system count as native there and get no Retreat warning, since no game data says where a faction is native ([#83](https://github.com/vanderaj/elitebgs/pull/83)).
- The Admin page has a Health tab for administrators: whether the backend, the EDDN and tick listeners and the guild bot are up, how many people are signed in, the EDDN listener's queue, message rate and messages turned away by reason, refreshed every 30 seconds ([#84](https://github.com/vanderaj/elitebgs/pull/84)).
- Squadron planning: on the new Squadron page, a logged-in user chooses a primary faction and up to ten more that their squadron supports, and up to ten enemy factions (first on the Profile page, moved in [#88](https://github.com/vanderaj/elitebgs/pull/88)). Below the choices, the page lists each faction's systems, most urgent first, with what to do there: how to win a conflict, avoid Retreat or use a state for a supported faction; for an enemy, the Law & Disorder actions that lower its influence, how to push it out when it is near or in Retreat, and which nearby factions could be steered into a conflict with it to lock its influence. A supported faction is never given harmful suggestions. The rules are summarised from Cmdr Purrfect's BGS guide (version 4). The strategies are data, in one catalogue file (`frontend/src/strategies/bgs.json`), checked when the site loads and by the tests, so they can be added to or changed without code changes ([#87](https://github.com/vanderaj/elitebgs/pull/87)).
- The home page's summary of the last tick lists influence moves from the biggest fall to the biggest rise, with a button to reverse the order, and warns when a squadron faction (primary, supported or enemy) is under 5% influence, has a Retreat pending or is in Retreat, saying how many days the Retreat has lasted, and when an enemy faction is over 65% influence (an editable catalogue threshold), has an Expansion pending or is expanding. Four or more of a faction's systems with the same warning share one line, except Retreats under way and systems over 65%. New pending states sit on the same line as the faction and system again ([#88](https://github.com/vanderaj/elitebgs/pull/88)).
- The Squadron page leaves out the systems hidden on a monitored faction's page, with the same Show them / Hide them button and system chooser. A hidden system that needs action now is still mentioned in the faction's summary ([#88](https://github.com/vanderaj/elitebgs/pull/88)).
- The API page explains how to add the MCP server to an AI assistant, lists its tools and gives example questions; the Guide links to it ([#91](https://github.com/vanderaj/elitebgs/pull/91)).
- Tables paged by the server (searches, a system's stations and installations, a faction's stations, the admin users list) offer 25 and 50 rows a page as well as 10 when there is more than one page; a search keeps the choice in its address. A system's stations come orbital first, then planetary ports, then settlements, each by name; the table sorts by station, type, owner or distance either way, and its owner column, like the station page, says Station owner ([#93](https://github.com/vanderaj/elitebgs/pull/93)).
- Logged-in commanders can set an installation's owner, from the factions in its system, with the pencil button on the system page: the game reports owners only in conflicts. The newest report wins, so a later conflict replaces a commander's choice. Each change is kept with who made it, and the Admin page's new Owner changes tab lists them and reverts a wrong one. The Guide, the privacy policy and the API page describe this ([#94](https://github.com/vanderaj/elitebgs/pull/94)).
- A Markets page compares a commodity's prices across groups of stations (by security, government, station economy, owner state, station type, or colonised against original) as a box plot and a table, and lists the best stations to sell or buy it, optionally near a system. Filters for economy and its strength, owner state, government, security, station type, origin, population and market age are kept in the address. It is linked from the top bar, where the API link is shortened to "API" below 1280 pixels to make room, and the Guide explains it ([#97](https://github.com/vanderaj/elitebgs/pull/97)).
- The Markets page can find black markets: "Sell it on a black market" lists the stations with one, with the same filters and near-system search, and the goods illegal at each when its market reported them. With a commodity, the cargo can be illegal at the station (only stations where it is, with its galactic average price) or stolen (any black market). The Guide explains black markets ([#100](https://github.com/vanderaj/elitebgs/pull/100)).
- The Markets page lists security levels from Low to High, in its chart, table and filter ([#99](https://github.com/vanderaj/elitebgs/pull/99)).
- An Outfitting page finds where to buy modules and ships: choose up to ten, and it compares the share of stations selling them all by security (Low to High), government, station economy, owner state, station type or origin, as bars and a table, and lists the stations selling them, nearest a system, newest report first or nearest the star. It shares the Markets page's filters, keeps its state in the address, and is linked from the top bar and explained in the Guide. To make room, the top bar shortens an overdue tick's warning below 1280 pixels ([#101](https://github.com/vanderaj/elitebgs/pull/101)).
- Station pages show the station's latest market (each commodity's prices, stock and demand, searchable, linking to the Markets page), the modules its outfitting sells by category, and the ships its shipyard sells, each linking to the other stations that sell it ([#103](https://github.com/vanderaj/elitebgs/pull/103)).
- Removed: the donation page, BGSBot pages, EDDB links and the old Vue 2 site ([#3](https://github.com/vanderaj/elitebgs/pull/3), [#10](https://github.com/vanderaj/elitebgs/pull/10), [#17](https://github.com/vanderaj/elitebgs/pull/17)).

### backend

- Express 5, current libraries, Node 26 ([#2](https://github.com/vanderaj/elitebgs/pull/2)).
- All database access goes through data modules, so routes never query directly ([#21](https://github.com/vanderaj/elitebgs/pull/21)).
- Chart images come from the same chart code as the website, rendered on the server ([#14](https://github.com/vanderaj/elitebgs/pull/14)).
- State chart images for a window that ends in the past stop at the end of the window, instead of drawing the last state up to today (upstream #150, [#48](https://github.com/vanderaj/elitebgs/pull/48)).
- One error handler, with shared error types for bad requests, missing data and busy resources ([#36](https://github.com/vanderaj/elitebgs/pull/36)).
- Users can delete their own accounts again; deleting an account signs it out everywhere ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#12](https://github.com/vanderaj/elitebgs/pull/12)).
- Discord login setup is documented, including making the first administrator ([#14](https://github.com/vanderaj/elitebgs/pull/14)).
- `GET /frontend/health` (administrators only) gathers every service's `/health` from this host, at addresses from the configuration (`EDDN_LISTENER_URL`, `TICK_LISTENER_URL`, `GUILD_BOT_URL`), with a short timeout, passing on only the fields each service is known to report ([#84](https://github.com/vanderaj/elitebgs/pull/84)).
- `PUT /auth/user/squadron` sets the logged-in user's squadron factions, checking the limits, that each faction exists and that none is on both sides ([#87](https://github.com/vanderaj/elitebgs/pull/87)).
- The Admin page's Health tab includes the MCP server (`MCP_URL`): whether it can reach the API, and how many requests it has handled and refused ([#91](https://github.com/vanderaj/elitebgs/pull/91)).

### eddn_listener

- Current libraries, Node 26 and zeromq 6 ([#3](https://github.com/vanderaj/elitebgs/pull/3)).
- Writes for each message happen in one transaction. Before, a failure could leave a record without its history ([#3](https://github.com/vanderaj/elitebgs/pull/3), [#25](https://github.com/vanderaj/elitebgs/pull/25)).
- Message filtering:
  - minimum software versions now apply to every message type ([#3](https://github.com/vanderaj/elitebgs/pull/3));
  - Legacy galaxy messages are dropped ([#3](https://github.com/vanderaj/elitebgs/pull/3));
  - systems with no BGS, such as prison megaship systems, are rejected ([#8](https://github.com/vanderaj/elitebgs/pull/8));
  - every message is checked against a schema of the fields used ([#20](https://github.com/vanderaj/elitebgs/pull/20)).
- Expected rejections are counted and shown on `/health` instead of being reported as errors ([#3](https://github.com/vanderaj/elitebgs/pull/3)).
- The watchdog reconnects after five minutes without messages ([#3](https://github.com/vanderaj/elitebgs/pull/3)).
- Faction presences are updated only from accepted system messages, one system at a time. This made a Spansh import about five times faster and ended write conflicts on large factions ([#8](https://github.com/vanderaj/elitebgs/pull/8)).
- Fixed:
  - station renames weren't recorded;
  - a missing happiness value broke a system update;
  - unparseable timestamps were accepted ([#20](https://github.com/vanderaj/elitebgs/pull/20)).
- Factions the game still lists at 0 influence after they have left a system are treated as gone, and those already stored are cleaned up by a database migration. A controlling faction at 0, as in a new colony, is kept (upstream #234, [#44](https://github.com/vanderaj/elitebgs/pull/44)).
- A faction's allegiance and government follow the game when they change, for example when a faction leaves the Federation to become independent. Before, they kept the values from when the faction was first seen (upstream #252, [#43](https://github.com/vanderaj/elitebgs/pull/43)).
- Messages are processed through a bounded queue: a set number at once, a set number waiting, and the rest dropped and counted, so a burst can't exhaust memory or the database pool ([#37](https://github.com/vanderaj/elitebgs/pull/37)).
- `/health` reports the queue's high-water mark: the most messages that have waited at once since start-up, and when, so the queue's limits can be judged from real traffic. The Admin page's Health tab shows it ([#89](https://github.com/vanderaj/elitebgs/pull/89)).
- Colonisation: surface settlements and ports are also stored from approach messages (EDDN's `approachsettlement` schema), so new colony settlements appear without anyone docking. Construction sites (depots and the colonisation ship), which disappear once a station is built, are rejected by name as `construction-site`, and each one's market id is logged for a trial: does the finished station keep it? ([#59](https://github.com/vanderaj/elitebgs/pull/59)).
- `npm run import:spansh` seeds a database from Spansh's galaxy dump through the same code path as live messages ([#8](https://github.com/vanderaj/elitebgs/pull/8)).
- PowerPlay values are read from FSDJump, Location and CarrierJump messages (an unusable value is dropped, not the message), and cleared when a system is outside PowerPlay. `npm run import:spansh -- --powerplay-only` fills them in from a Spansh dump without touching anything else ([#75](https://github.com/vanderaj/elitebgs/pull/75)).
- Rejection counts say why: jumps into systems with no factions, nearly all of the old `invalid-message` count, are counted as `unpopulated`, and fleet carriers that give no distance from the star as `fleet-carrier`. A system message with an empty allegiance, which some new colonies send, is no longer rejected: it takes the controlling faction's allegiance ([#80](https://github.com/vanderaj/elitebgs/pull/80)).
- Megaships owned by a faction of their own system, such as Dove Enigma, Dionysus and the Colonia bridge ships, are now stored as stations: they don't move and count as BGS assets. Stronghold carriers, detention and rescue ships and The Gnosis are still turned away, from EDDN and from the Spansh import ([#81](https://github.com/vanderaj/elitebgs/pull/81)).
- Installations are recorded from FSS signal scans (EDDN's `fsssignaldiscovered` schema) and from conflict stakes, which also give their owner. The Spansh import now brings in the surface settlements Spansh lists without a type (most Odyssey settlements), and skips construction sites listed by name. A site moved from MongoDB is brought up to date with a Spansh import after the copy ([#82](https://github.com/vanderaj/elitebgs/pull/82)).
- The construction-site market id trial is over: a finished surface settlement or port keeps its site's market id, an orbital station gets a new one. Sites are no longer logged, only counted as `construction-site` ([#85](https://github.com/vanderaj/elitebgs/pull/85)).
- Markets are read from EDDN's `commodity` schema for stations the listener already knows, so fleet carriers and construction sites are left out. Commodities a market neither buys nor sells, and doesn't flag as produced or consumed, aren't stored. Companion API messages (game version `CAPI-Live-*`) are accepted as the live galaxy; `CAPI-Legacy-*` is still turned away. `/health` counts markets stored and deleted ([#95](https://github.com/vanderaj/elitebgs/pull/95)).
- Outfitting is read from EDDN's `outfitting/2` and `outfitting/3` schemas and shipyards from `shipyard/2`, for stations the listener already knows. Pre-engineered modules sold only for merc coins are left out of `outfitting/3` messages; `outfitting/2` can't tell them apart. `/health` counts outfitting and shipyards stored and deleted ([#98](https://github.com/vanderaj/elitebgs/pull/98)).
- The Spansh import also brings in each station's market, outfitting and shipyard reported in the last 30 days, through the same code as EDDN's messages, so newer EDDN reports win. Spansh has no mean prices or demand and supply levels, so those are left empty. `--markets-only` adds them to an already seeded database ([#102](https://github.com/vanderaj/elitebgs/pull/102)).

### tick_listener

- Records ticks again: tick.edcd.io moved to Socket.IO 4, which the old client couldn't talk to ([#4](https://github.com/vanderaj/elitebgs/pull/4)).
- Fetches missed ticks after every reconnection, and the full history on an empty database ([#4](https://github.com/vanderaj/elitebgs/pull/4)).
- Checks tick values, and saves each tick once ([#4](https://github.com/vanderaj/elitebgs/pull/4)).
- The unreliable in-house tick detector is removed: tick.edcd.io is the only tick source ([#1](https://github.com/vanderaj/elitebgs/pull/1)).

### guild_bot

- discord.js 14 ([#5](https://github.com/vanderaj/elitebgs/pull/5)).
- Acts only in the configured server, and survives missing settings or channels ([#5](https://github.com/vanderaj/elitebgs/pull/5)).
- Finishes handling a member who is joining before it shuts down ([#34](https://github.com/vanderaj/elitebgs/pull/34)).

### mcp

- New service: a Model Context Protocol server (MCP 2026-07-28, with 2025 clients served too) at `/mcp` over Streamable HTTP, and over stdio for local use. Its eleven read-only tools search and summarise factions, systems, stations, installations, ticks, expansion targets and PowerPlay Boom systems, with history windows that start from the last value before the period. They accept and show the game's display names ("Boom", "Democracy"), trim long lists and say what they left out, and tell the model that names in results are data. It reads only the public API, passing each client's IP on so the API's per-IP limit applies to it, and adds its own per-IP limit, a cap on requests at once, small request bodies and Host and Origin checks. A test fails when an API operation has neither a tool nor a stated reason ([#91](https://github.com/vanderaj/elitebgs/pull/91)).
- A twelfth tool, `get_service_health`, says whether the services are up and when data last arrived, and installations say whether a conflict or a commander reported their owner ([#94](https://github.com/vanderaj/elitebgs/pull/94)).
- Three market tools: `get_market_stats` compares a commodity's prices across groups of stations, `find_markets` finds where to sell or buy it, near a system if asked, and `list_commodities` lists the commodities ([#96](https://github.com/vanderaj/elitebgs/pull/96)).
- `find_black_markets` finds stations with a black market, where a commodity is illegal if asked, near a system if asked ([#100](https://github.com/vanderaj/elitebgs/pull/100)).
- Seven outfitting and shipyard tools: `find_outfitting` and `find_shipyards` find where to buy modules or ships, near a system if asked; `get_outfitting_stats` and `get_shipyard_stats` compare how often groups of stations sell them; `list_modules` and `list_ships` list them by display name; and `get_station_equipment` says what one station sells. Modules and ships are named as the game shows them, with suggestions for a name that doesn't match ([#99](https://github.com/vanderaj/elitebgs/pull/99)).
- `get_station_market` gives one station's market: what it sells and buys, at what prices, and what is illegal there ([#103](https://github.com/vanderaj/elitebgs/pull/103)).

### Deployment

- systemd units for each service, hardened and given secrets through systemd credentials; pm2 is removed ([#15](https://github.com/vanderaj/elitebgs/pull/15)).
- nginx serves the website and proxies the backend, with TLS, rate limits, security headers and a Content Security Policy. The frontend's Express server is removed ([#15](https://github.com/vanderaj/elitebgs/pull/15)).
- Scripts to install a host, build a release, deploy with a health check and automatic rollback, and roll back by hand ([#15](https://github.com/vanderaj/elitebgs/pull/15)).
- Serving under a path of another site's domain, and rules for ModSecurity with the OWASP Core Rule Set ([#16](https://github.com/vanderaj/elitebgs/pull/16)).
- Docs cover install, PostgreSQL setup and sharing a server, backups, disk space, seeding and migrating from MongoDB ([#15](https://github.com/vanderaj/elitebgs/pull/15), [#16](https://github.com/vanderaj/elitebgs/pull/16), [#25](https://github.com/vanderaj/elitebgs/pull/25)).
- The MCP server has its own hardened unit, `elitebgs-mcp`, behind nginx at `/mcp`, and is part of releases, deploys and health checks ([#91](https://github.com/vanderaj/elitebgs/pull/91)).
- `install.sh` no longer removes nginx's default site when it sets up a domain of its own, which another site on the host may use. A new page, `docs/ops/first-deploy.md`, takes a seeded development database to a running production site in order, and the seeding dump command leaves out the test schemas and development logins ([#86](https://github.com/vanderaj/elitebgs/pull/86)).

### Architecture

- npm workspaces with one lockfile. Shared packages: `@elitebgs/db` for the schema, migrations, connections and transactions ([#25](https://github.com/vanderaj/elitebgs/pull/25)), and `@elitebgs/service` for configuration, logging, errors, HTTP and the start-up and shutdown lifecycle ([#34](https://github.com/vanderaj/elitebgs/pull/34), [#36](https://github.com/vanderaj/elitebgs/pull/36)).
- The EDDN listener's message handling is split into small modules (checks, comparisons, conflicts, factions, systems, stations), with no change in behaviour ([#39](https://github.com/vanderaj/elitebgs/pull/39)).
- The backend's public API work moved into query functions shared by the routes and the chart generator, with one cache middleware. Chart images no longer call the API over HTTP, so they stop sharing one rate-limit quota between every client, and a request the API refuses (such as too much history) now gets the API's `400` instead of a `500` ([#40](https://github.com/vanderaj/elitebgs/pull/40)).
- Faction, system, station and user ids each have their own type, so passing one kind where another belongs is caught when the code is checked. Ids from requests are checked in one place ([#41](https://github.com/vanderaj/elitebgs/pull/41)).
- Charts live in one module shared by the website and the backend ([#13](https://github.com/vanderaj/elitebgs/pull/13)).
- The phase 3 architecture plan is in `docs/design/architecture.md` ([#33](https://github.com/vanderaj/elitebgs/pull/33)).

### Development

- Every service is strict TypeScript, run directly by Node 26 with no build step ([#18](https://github.com/vanderaj/elitebgs/pull/18)–[#20](https://github.com/vanderaj/elitebgs/pull/20), [#22](https://github.com/vanderaj/elitebgs/pull/22), [#24](https://github.com/vanderaj/elitebgs/pull/24)), with stricter lint rules ([#27](https://github.com/vanderaj/elitebgs/pull/27)).
- One Prettier format for the whole repository ([#18](https://github.com/vanderaj/elitebgs/pull/18)).
- A local stack in containers (`dev/compose.yaml`), and a development proxy at `localhost:3010` in TypeScript ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#24](https://github.com/vanderaj/elitebgs/pull/24)). Supported server and runtime versions are recorded in `docs/ops/versions.md` ([#6](https://github.com/vanderaj/elitebgs/pull/6)).
- Tests against a real database:
  - API snapshots checked against the OpenAPI document;
  - a replay of real EDDN data that must reproduce the fixtures exactly;
  - process tests for start-up and shutdown;
  - accessibility tests with Playwright and axe ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#3](https://github.com/vanderaj/elitebgs/pull/3), [#9](https://github.com/vanderaj/elitebgs/pull/9), [#34](https://github.com/vanderaj/elitebgs/pull/34)).
- CI runs lint, type checks, every test suite, the OpenAPI check, deployment config checks, `npm audit`, gitleaks and CodeQL ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#23](https://github.com/vanderaj/elitebgs/pull/23)).
- Project skills and `CLAUDE.md` describe the workflows ([#1](https://github.com/vanderaj/elitebgs/pull/1), [#27](https://github.com/vanderaj/elitebgs/pull/27), [#35](https://github.com/vanderaj/elitebgs/pull/35)).
- `CHANGELOG.md` (this file).
- Backend tests refuse to start when the app's database connection isn't in the test schema, so a test that imports the database too early can't reach development data ([#99](https://github.com/vanderaj/elitebgs/pull/99)).
- The frontend skill describes the finished Vue 3 site instead of the migration, with two vetted Vue skills vendored from vuejs-ai/skills ([#56](https://github.com/vanderaj/elitebgs/pull/56)).

## 8.1.1 (2024-09-07)

The original project's last release.

- eddn_listener: a message with an old game version no longer crashes the listener.
- eddn_listener: handles a faction history entry being added when the faction's record wasn't updated.

## 8.1.0 (2023-03-27)

The baseline this changelog starts from. For earlier changes, see the [original repository](https://github.com/elite-kode/elitebgs).
