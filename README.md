# Elite BGS

A website to track the background simulation in Elite Dangerous

Elite BGS records the state of factions, systems, stations and conflicts in the Elite Dangerous background simulation, using data that players share through [EDDN](https://github.com/EDCD/EDDN), and keeps the full history. It also keeps each station's latest market, and its Markets page compares a commodity's prices by security, government, economy, owner state, station type and colonised against original stations, and lists the best places to sell or buy it, or the black markets that buy stolen and illegal goods. It also keeps each station's latest outfitting and shipyard, and its Outfitting page, the API and MCP tools find the stations that sell a module or ship and compare how often each kind of station sells it.

## Elite BGS API

For ultimate immersion and BGS control, we require not only the latest data but also historical ones. The Elite BGS API stores information which changes regularly in a historical format. Thus, one can always look up the events that led to the current Civil War, for instance.

The API is read-only, free to use and needs no key. It is described by an [OpenAPI 3.1 specification](openapi/openapi.yaml), served at `/api/ebgs/v6/openapi.json` with a browsable reference at `/api/ebgs/v6/docs`. It follows Semantic Versioning: the major version is in the path, and every response carries the full version in an `API-Version` header. This is version 6; the original Elite BGS API (v5) is not served. See the [API changelog](openapi/CHANGELOG.md).

AI assistants can use the same data through the site's MCP ([Model Context Protocol](https://modelcontextprotocol.io)) server at `/mcp` (Streamable HTTP; in Claude Code, `claude mcp add --transport http elitebgs https://<site>/mcp`). Its read-only tools find and summarise factions, systems, stations, ticks, expansion targets, PowerPlay Boom systems, station markets, outfitting and shipyards, with history. To run it locally over stdio against any Elite BGS site, point an MCP client at `node mcp/src/stdio.ts` with `MCP_API_URL` set to the site's address (for example `https://example.org`; the tools add `/api`).

## Running your own

Elite BGS runs on Node.js, PostgreSQL and (optionally) Redis, behind nginx. [CONTRIBUTING.md](CONTRIBUTING.md) sets up a development copy; [docs/ops/deploy.md](docs/ops/deploy.md) covers a production host, on its own or sharing a domain or a PostgreSQL server with other sites. [docs/ops/first-deploy.md](docs/ops/first-deploy.md) takes a seeded development database to a running production site, step by step. A site that still stores its data in MongoDB moves to PostgreSQL with [docs/ops/migrate-from-mongodb.md](docs/ops/migrate-from-mongodb.md).

## Contributing

If you find a bug, please create an issue in the issue tracker in Github, properly detailing the bug and reproduction steps.

If you are willing to contribute to the project, read the [local environment setup instructions](CONTRIBUTING.md), and please work on a fork and create a pull request.

## Credits

This is the Elite BGS EDCD Edition.

Cmdr Garud created Elite BGS in 2017 and wrote most of it over the years that followed: the EDDN listener that records what commanders report, the historical API that lets anyone look back at the events behind a war or an election, the influence and state charts, the trends of pending and recovering states, and the tick tracker. He built it for the community, with the support of his squadron, [Knights of Karma](https://knightsofkarma.com), and ran it at elitebgs.app for commanders and squadrons across the galaxy.

The EDCD Edition carries his work forward on a current platform, with a rewritten website, an updated back end and version 6 of the API. Everything here stands on what he designed.

Thank you also to everyone who has contributed code, bug reports and ideas to Elite BGS. See the [list of contributors](https://github.com/vanderaj/elitebgs/graphs/contributors).

## License

Developed under [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).
