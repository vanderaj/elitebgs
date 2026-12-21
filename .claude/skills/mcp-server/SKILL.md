---
name: mcp-server
description: Build and maintain the Elite BGS MCP server, which exposes the public read-only API (factions, systems, stations, conflicts, ticks, history) as Model Context Protocol tools and resources, and keep it in step with the OpenAPI spec. Use when adding or changing an API endpoint, when working in the mcp package, on MCP tool names, descriptions or schemas, transport, rate limits, or docs for connecting MCP clients.
---

# MCP server

## Shape

- A separate workspace package `mcp/`, written in TypeScript with the official `@modelcontextprotocol/sdk` (check the current version and spec revision before starting or upgrading).
- **Transport:** streamable HTTP, mounted behind nginx at `https://elitebgs.app/mcp`. Also stdio, for local use (`npx`/`node dist/stdio.js`). One codebase, two entry points.
- **Data access:** call the public REST API through the typed OpenAPI client (`openapi-fetch` with generated types). Don't query the database directly. That way the MCP gets the same validation, caching, rate limits and behaviour as the API, and can't reach anything the API doesn't expose.
- Runs as its own systemd unit, `elitebgs-mcp` (see `deploy-vps`), with its own `/healthz`.

## Tools: derived from the spec

- One tool per public read operation, named from the OpenAPI `operationId` in snake_case (`get_factions`, `get_system_history`, `get_ticks`, ...). A small, curated set beats a mechanical one-to-one dump: merge or skip operations that don't help an LLM, and add task-shaped tools where they help (e.g. `faction_overview`, which returns current presence, states and recent influence trend).
- The input schema comes from the spec's parameters, with tight bounds (max page size, history window, string lengths, enums for states/economies/etc.). Required parameters are truly required.
- Descriptions explain the Elite Dangerous meaning (influence, states, conflicts, ticks) and how to page or narrow results. They contain no instructions that DB content could override.
- **Output:** concise structured JSON (`structuredContent` plus a short text summary), with large arrays trimmed and paging info included. Never pass raw database rows through.
- Tool annotations: `readOnlyHint: true`, `openWorldHint: false`.
- A test enumerates the spec's public operations and fails if one has no tool (or explicit exclusion) or if a tool's schema has drifted from the spec. That keeps the MCP in step whenever the API changes.

## Resources and prompts (optional)

Resources for stable reference data (lists of states, economies, governments; the API docs). Add prompts only if the user wants them.

## Security (public endpoint)

- **Read-only, anonymous.** No auth-bearing tools, nothing under `/auth`, `/frontend` or admin.
- Per-IP and per-session rate limits, at least as strict as the API's (in memory, like the API's; Redis is optional and must not be required). Request size and timeout limits. A maximum number of concurrent sessions.
- Validate the `Origin` header on streamable HTTP (to block DNS rebinding). Bind to localhost behind the proxy.
- Treat all API data (faction/system names from EDDN) as untrusted text, and never let it shape instructions.
- Log tool name, latency and errors, not full payloads.
- Include it in every `security-sweep`.

## Testing

Unit tests for each tool against a mocked API client. An integration test using the SDK's client against the server and the local stack (see `dev-stack`). Manual check with the MCP Inspector (`npx @modelcontextprotocol/inspector`).

## Docs

Keep the in-site MCP page and README section up to date (see `user-docs`): endpoint URL, how to add it to Claude and other clients, the list of tools, rate limits, and example questions.
