# Seeding a new installation

A new Elite BGS database starts empty. EDDN only reports systems and stations that players visit, so without seeding it takes weeks before most of the bubble shows up. Seed it once from a Spansh galaxy dump, then let the EDDN listener keep it current.

## What you get

- Every populated system (about 160,000) with its factions, influence and states, and every BGS station (starports, outposts, planetary ports and settlements).
- One history entry per system, faction presence and station, marked `updated_by: "Spansh"` and dated from Spansh's own timestamps, so charts start from the dump date.
- Tick history comes separately: `tick_listener` loads every tick since 2018 when it first connects.

Not included: conflicts and faction happiness (Spansh doesn't have them; EDDN fills them in as players visit), history before the dump, fleet carriers, megaships (including prison megaship systems, which have no BGS) and colonisation construction sites. Details are in [docs/design/spansh-import.md](../design/spansh-import.md).

## Steps

1. **Set up the database and configuration** as in [CONTRIBUTING.md](../../CONTRIBUTING.md): MongoDB as a replica set, `.env`, and the `configs` document. The models create their indexes, including the unique ones, on first use.

2. **Download the dump** into a directory of its own (about 4.8 GB compressed, tens of GB once decompressed; the importer streams it, so it stays compressed on disk):

   ```console
   mkdir -p ~/spansh && curl -fL -o ~/spansh/galaxy_populated.json.gz https://downloads.spansh.co.uk/galaxy_populated.json.gz
   ```

   Only `galaxy_populated` is needed; `galaxy_stations` and `factions` add nothing for the BGS.

3. **Try a dry run**, which converts records without writing and reports any values the importer can't map:

   ```console
   cd eddn_listener
   npm run import:spansh -- --file ~/spansh/galaxy_populated.json.gz --limit 5000 --dry-run
   ```

   `unmapped values` should be empty. If Frontier has added a government, economy, state, station type or service since the importer was written, add it to the tables in `spansh/convert.js`; records with unknown values are skipped, never stored.

4. **Import**, one process per CPU core you can spare, each with its own shard:

   ```console
   for k in 0 1 2 3 4 5 6 7; do
     npm run import:spansh -- --file ~/spansh/galaxy_populated.json.gz --shard $k/8 > import-$k.log 2>&1 &
   done
   wait
   ```

   Each process prints its progress every 30 seconds (`--report-every`) and a summary at the end, and exits non-zero if the listener failed on any record. The EDDN listener can keep running during the import: newer data always wins.

5. **Run it a second time** the same way. Systems and stations already imported are skipped quickly. The second pass imports the stations whose owning faction was first met in a system that another shard hadn't reached yet (counted as `station-system-or-faction-unknown` in the first pass's rejections), and retries the records counted as `listener errors`: shards updating the same big faction at once can keep hitting write conflicts for longer than MongoDB's two-minute retry window. If the second pass still reports a few `listener errors`, run just those shards again.

   About 4,000 `station-system-or-faction-unknown` rejections remain after the second pass, and that is expected. Those stations are owned by something that isn't a BGS faction in any system, mostly Brewer Corporation's colonisation facilities and stations run by Powerplay leaders or the Pilots' Federation.

## Time and disk space

Measured with the December 2026 dump on a 16-thread desktop under WSL, with 8 shards of `--concurrency 2` and the EDDN listener running:

- The first pass took about 3 hours. About 270 of 160,000 systems failed with write conflicts and were picked up by the second pass.
- The database ends up with about 38 GB of data, which WiredTiger compresses to about 10 GB on disk, plus about 0.4 GB of indexes. Almost all of it is faction history (`ebgshistoryfactionv5`, about 690,000 documents), because each faction history entry lists every system the faction is in (`systems`), and big factions are in over 1,500. Allow at least 20 GB free for the database, plus room for growth: EDDN adds faction history at every tick.
- The dump itself is 4.8 GB and stays compressed.

## Re-running later

The import is safe to repeat with a newer dump: a system or station is only written when the dump is newer than what the database has. It doesn't delete anything, so systems that have since lost their population stay as they were.

## Existing databases

A database created before the unique indexes (December 2026) needs `node backend/migrations/20261220-unique-keys.js` first. It reports duplicate factions, systems or stations instead of guessing how to merge them; fix those by hand and run it again.

A database whose faction history entries still carry `systems` lists (anything written before 21 December 2026) needs `node backend/migrations/20261221-faction-history-left.js`. The lists were 99% of the collection and made history for large factions fail. The migration records each past retreat as a `left` entry, from system history, then removes the lists. Run it with `--dry-run` first to see the counts. It is safe to run while the listener is writing, and to run again. On a seeded database of about 700,000 entries it took under two minutes, and the faction history went from 40 GB of data to 0.3 GB.

Removing the lists frees space inside MongoDB's files but doesn't shrink them. To give the disk space back, compact the collection afterwards, in `mongosh` as a user with the `compact` privilege. Stop the listener first. On a single-node replica set (the development setup) MongoDB refuses to compact the primary unless you add `force: true`; on that seeded database it took 7 seconds and freed 10 GB.

```js
db.getSiblingDB('elite_bgs').runCommand({ compact: 'ebgshistoryfactionv5', force: true })
```
