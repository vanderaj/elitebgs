# PostgreSQL prototype

Can PostgreSQL replace MongoDB as Elite BGS's database, and how would it perform? This prototype copies the development database into PostgreSQL and times the same API queries and the listener's write pattern on both. Measured 21 December 2026. The code is in `tools/pg-prototype/`.

## Summary

- **Reads:** PostgreSQL answered all five benchmark queries faster than MongoDB once warm. The largest gain was on large factions: The Dark Wheel with 30 days of history took 35 ms against 76 ms. Both databases returned the same data.
- **Writes:** in the listener's pattern (one transaction per system message), PostgreSQL ran about 3 times as many transactions a second one at a time and about 5–6 times as many with 8 at once. Both are far above EDDN's rate of a few relevant messages a second.
- **Disk:** PostgreSQL needs more space, because it doesn't compress ordinary rows. Stored as MongoDB stores it, the data took 2.35 GB, against about 0.9 GB for a fresh MongoDB copy (0.6 GB with zstd). Storing station services as small codes instead of JSON brings it to about 1.2 GB.
- **Effort:** the real cost of a move is rewriting the data layer, chiefly the listener's write path (`eddn_listener/schemas/journalv5.js`), not the queries.

Recommendation: PostgreSQL is a sound replacement on performance, and the evidence doesn't favour staying on MongoDB for speed. Decide before the architecture phase. If the answer is yes, build the shared data package on PostgreSQL rather than on Mongoose. See [Recommendation](#recommendation).

## Method

- **Machine:** the development box. That is an AMD Ryzen 7 3800X (8 cores, 16 threads), 31 GB RAM, running Fedora 44 under WSL2 with ext4 on a virtual disk. Both databases ran in Podman containers on the same machine, alongside the running development stack.
- **MongoDB:** 9.0, single-node replica set, WiredTiger cache of 15 GB, which holds the whole database. It is the live development database: the EDDN listener kept writing to it during the runs, which adds some noise to MongoDB's figures.
- **PostgreSQL:** 19.0 (`pg.sh`), with `shared_buffers=2GB`, `effective_cache_size=8GB` and `work_mem=64MB`. Durability settings stayed at their defaults: `fsync` on and `synchronous_commit` on. The data set fits in memory, as it does for MongoDB.
- **Data:** `load.js` copied every collection into the schema in `schema.sql` in 185 s, reading MongoDB only. The rows were:
  - 77,673 factions and 677,438 faction presences;
  - 162,013 systems and 597,682 stations;
  - 761,377 faction, 177,751 system and 602,933 station history entries;
  - 3,752 ticks.

  One station history entry was skipped because its station was not in the copy.
- **Reads:** `bench.js` runs each query from the API through the database driver: MongoDB's pipelines as the v6 routes build them, including the paginate plugin's separate count query, and PostgreSQL's equivalent SQL. The timings are database round trips measured in Node, including decoding the result into JavaScript objects. They include no HTTP, validation or Redis. "First" is the first run in a fresh process; for PostgreSQL it follows a restart that empties its shared buffers. Neither run starts truly cold: the operating system's file cache stayed warm, and the shared development MongoDB was not restarted. "Median" and "p95" are over the 20 runs that follow.
- **Writes:** each transaction does what the listener does for one system message:
  - upsert the system by `system_address`;
  - write a system history entry;
  - for each of its 5 factions, replace or add the faction's presence in that system and write a faction history entry.

  The run makes 500 new systems one at a time, then updates the same 500 systems 8 at a time. Factions come from a pool of 50, so presence lists grow as they do in use. It ran on scratch collections (`pgproto_*` in `elite_bgs_fixtures`) and a scratch schema, both dropped afterwards.

## Schema mapping

| MongoDB collection | PostgreSQL | jsonb columns |
| --- | --- | --- |
| `ebgsfactionv5` | `factions`, plus `faction_presence` (one row per faction and system, key `(faction_id, system_id)`) | presence: `active_states`, `pending_states`, `recovering_states`, `conflicts` |
| `ebgssystemv5` | `systems` (unique `system_address`, now `bigint`) | `name_aliases`, `factions` (the system's own faction list), `conflicts` |
| `ebgsstationv5` | `stations` (unique `market_id`, now `bigint`) | `name_aliases`, `all_economies`, `services` |
| `ebgshistoryfactionv5` | `faction_history`, indexed on `(faction_id, updated_at)` and `(system_id, updated_at)` | states, `conflicts` |
| `ebgshistorysystemv5` | `system_history`, indexed on `(system_id, updated_at)` | `factions`, `conflicts` |
| `ebgshistorystationv5` | `station_history`, indexed on `(station_id, updated_at)` | `services` |
| `ticktimesv4` | `ticks` (key `time`) | — |

Keys are `bigint` identities; the loader maps ObjectIds to them. Names that MongoDB stores beside an id only to save a lookup, such as `faction_name` in faction history, are dropped. Faction presence becomes a table because the API filters and joins on it: it is how a system finds its factions' details, and how a faction lists its systems. The nested lists that are only stored and returned stay as `jsonb`.

The prototype has no foreign keys, matching MongoDB. A real schema should add them once the data is clean. The copy found only one dangling reference.

## Results

### Reads (ms)

| Query (API equivalent) | MongoDB first | MongoDB median | MongoDB p95 | PostgreSQL first | PostgreSQL median | PostgreSQL p95 | Same answer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| The Dark Wheel (`/factions?name=`, 4,434 presences) | 82.1 | 51.8 | 62.2 | 50.2 | 23.4 | 26.2 | yes* |
| The Dark Wheel with 30 days of history (2,226 entries) | 80.8 | 76.1 | 80.2 | 93.7 | 34.7 | 41.3 | yes* |
| Sol with 30 days of history and `factionDetails=true` | 6.2 | 4.1 | 5.0 | 26.6 | 1.2 | 1.5 | yes |
| Stations in Sol (`/stations?system=sol`, page of 10 of 61) | 2.0 | 1.3 | 1.5 | 5.0 | 0.7 | 0.9 | yes |
| Ticks in the last 30 days (33) | 2.5 | 0.8 | 1.2 | 1.3 | 0.5 | 0.6 | yes |

\* MongoDB had one more Dark Wheel presence and one more history entry than the copy. The listener wrote them after the copy was taken: the extra presence is dated 21:51:14, and the copy's newest faction history entry is 21:49:14. All other counts, the 30-day tick list and the six factions' influences in Sol matched exactly.

For comparison, the same requests through the HTTP API on MongoDB earlier, uncached, took 86, 168, 29, 10 and 10 ms. The rest of that time is Express, validation and serialisation, which a database change doesn't touch.

PostgreSQL's first runs are slower where its shared buffers had just been emptied. The Sol query's 26.6 ms fell to 1.2 ms on the second run.

How the JSON is built matters. Returning The Dark Wheel's 4,434 presences by converting rows to `jsonb` and merging documents took 90 ms. Building `json` (not `jsonb`) and returning it as a column took 21–24 ms. The query itself runs in under 1 ms on the server; the rest is transfer and decoding. A real data layer should return rows or `json`, and build documents in the application where that is simpler.

### Writes (transactions per second)

| | MongoDB | PostgreSQL |
| --- | --- | --- |
| One at a time (500 new systems) | 87 | 280 |
| 8 at once (500 updates) | 253 | 1,429 |

Each transaction is 1 system upsert, 1 system history insert, 5 presence upserts and 5 faction history inserts. In MongoDB a presence update rewrites part of a faction document whose array grows with every system the faction is in; in PostgreSQL it is one row. That difference grows for the largest factions (4,000+ presences), which this test, with 50 to 100 presences per faction, understates. EDDN delivers a few BGS-relevant messages a second, so both databases have ample headroom.

### Disk (MB, data plus indexes)

| Data | MongoDB live (snappy) | MongoDB fresh copy (snappy / zstd) | PostgreSQL as copied | PostgreSQL, services as codes |
| --- | --- | --- | --- | --- |
| Factions and presence | 76 + 31 | — | 113 + 54 | same |
| Systems | 63 + 44 | — | 124 + 28 | same |
| Stations | 234 + 128 | 132 / 82 (data) | 836 + 87 | 282 + 87 |
| Faction history | 1,130 + 79 | 56 / 25 (data) | 137 + 60 | same |
| System history | 57 + 32 | 41 / 11 (data) | 117 + 10 | same |
| Station history | 150 + 57 | 135 / 48 (data) | 746 + 31 | 138 + 31 |
| **Total** | **2,081** | **about 900 / 600** | **2,350** | **about 1,190** |

- **The live MongoDB figure is inflated.** Faction history takes 1,130 MB on disk against 56 MB for a fresh copy: space WiredTiger has not handed back after earlier deletions and rewrites. A resync or compaction recovers it. The fresh-copy figures come from the disk-space measurements of 20–21 December 2026 and count data only. Their index sizes weren't measured separately; the live ones total about 370 MB.
- **PostgreSQL doesn't compress rows under 2 KB.** Most Elite BGS rows are smaller than that, so they are stored as written. Station services were 70% of a station row: about 1 KB of `jsonb` (`[{name, name_lower}, ...]`). Storing them as an array of small codes, from the 38 distinct services, cut stations to 282 MB and station history to 138 MB. The same treatment would help the faction lists in system history (about 460 bytes a row), and state names could become an enum or codes.
- **Growth:** MongoDB grows about 30 MB a day, mostly faction history: about 90,000 entries a day (`docs/ops/deploy.md`). In PostgreSQL a faction history row takes about 260 bytes with its indexes (197 MB for 761,377 rows), so the same entries come to about 23 MB a day, under 1 GB a month, before the smaller system and station history. That is manageable on a host with 24 GB free, but more disk is the main cost of the move. Partitioning history by month, which would also make old history cheap to archive or compress, is worth designing in from the start.

## What would be hard in a real migration

- **The listener's write path.** `eddn_listener/schemas/journalv5.js` (about 1,300 lines) works through Mongoose documents, positional array updates (`setFactionPresence`, `removeFactionPresence`), the E11000 retry in `inTransaction`, and comparisons against the last history record. It would become explicit upserts with `ON CONFLICT`, unique-violation retries (SQLSTATE 23505), and lookups of the latest history row. This is the bulk of the work and the place to be careful: the replay test (`eddn_listener/test/replay.test.js`) must reproduce the stored data exactly.
- **The API's aggregation pipelines.** The v6 routes build six, with `$lookup`, `$filter`, `$map`, `$reduce` and `$elemMatch` filters. Translated, they become joins on `faction_presence`, which is simpler, and filters on `jsonb` state lists. The faction history `$lookup`, the one that hit MongoDB's 100 MB limit, becomes an indexed range scan with a `LIMIT`. The 10,000-entry history cap and its 400 response carry over unchanged. The `count` variants ("the latest N entries per system") become `ROW_NUMBER() OVER (PARTITION BY system_id ...)` or `LATERAL` subqueries.
- **The API's shape.** Responses carry MongoDB's `_id` strings. Keeping the OpenAPI contract means mapping `bigint` ids to the existing format, or keeping the ObjectId as a column for the API (12 bytes as `bytea`). Changing the ids is a breaking change: API 7.0.
- **Transactions.** These get simpler: PostgreSQL needs no replica set. The listener's per-message transaction maps directly onto `BEGIN`/`COMMIT`.
- **Test fixtures.** The backend and listener fixtures are MongoDB Extended JSON produced by replaying the EDDN sample. They would be regenerated the same way, by replaying the sample through the new listener into PostgreSQL, and dumped as SQL or JSON. `api-v6.test.js`'s snapshots and OpenAPI checks then show whether the API is unchanged.
- **Other places that use MongoDB:**
  - sessions (connect-mongo: use a PostgreSQL session store);
  - the `configs` document;
  - users;
  - the Spansh importer (it goes through the listener, so it follows);
  - the migrations;
  - `dev/compose.yaml`, the deployment docs and the CI service containers.
- **The data move:** a one-off copy like `load.js`, run with the listener stopped. It took about 3 minutes here.

## Recommendation

1. **Performance doesn't argue against PostgreSQL.** It was faster for every read once warm and for writes, on the same machine and the same data. The one cost is disk: about 1.2–2.4 GB now against 0.6–0.9 GB, and faster growth. That is manageable with compact encodings for repeated lists and monthly history partitions.
2. **The operational case is the stronger one:**
   - no replica set requirement;
   - Debian packages PostgreSQL itself (17 in Debian 13; the PGDG repository has 19), while MongoDB is not in Debian because of its licence;
   - routine `pg_dump` and point-in-time recovery;
   - easy ad hoc SQL for anyone analysing BGS data.
3. **When:** make the decision before the architecture phase, after the TypeScript conversion. If it is yes, build the shared data package directly on PostgreSQL, with a typed schema and migrations (for example Drizzle or Kysely), so the data layer is written once. Until then, keep database access in small per-service functions rather than inline Mongoose queries, so the swap stays mechanical.
4. **Before deciding:** if more evidence is wanted, port the listener's `trackSystem` for one event type to PostgreSQL and run the replay test against it. The write path is where the risk is, and this prototype only mimics its shape.

## Reproducing

```sh
cd tools/pg-prototype
npm install
sh pg.sh start                              # PostgreSQL 19 on 127.0.0.1:5433; password in .secret/ (gitignored)
node --env-file=../../.env load.js          # copy the dev MongoDB (read-only); about 3 minutes
sh pg.sh restart                            # empty PostgreSQL's cache before timing first runs
node --env-file=../../.env bench.js         # --runs 20 --writes 500 by default; --no-writes for reads only
sh pg.sh rm                                 # remove the container, its data and the password
```

`load.js` and `bench.js` read the backend's MongoDB settings (`MONGO_URL`, `MONGO_USER`, `MONGO_PASSWORD`) from the environment or the repository's `.env`. The write test uses `pgproto_*` collections in `elite_bgs_fixtures` (override with `PGPROTO_MONGO_SCRATCH_DB`) and drops them afterwards. Don't run it while `tools/fixtures/build.js` is rebuilding the fixtures.
