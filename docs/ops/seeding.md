# Seeding a new installation

A new Elite BGS database starts empty. EDDN only reports systems and stations that players visit, so without seeding it takes weeks before most of the bubble shows up. Seed it once from a Spansh galaxy dump, then let the EDDN listener keep it current.

## What you get

- Every populated system (about 160,000) with its factions, influence and states, and every BGS station: starports, outposts, planetary ports, settlements, and megaships owned by a faction of their system, such as Dove Enigma. Spansh lists most Odyssey surface settlements without a type. They are imported as an approach message would record them, with no type or distance from the star, until someone docks there.
- One history entry per system, faction presence and station, marked `updated_by: "Spansh"` and dated from Spansh's own timestamps, so charts start from the dump date.
- Tick history comes separately: `tick_listener` loads every tick since 2018 when it first connects.
- Each imported station's market, outfitting and shipyard, when the dump's copy was reported in the last 30 days (the age at which the listener deletes them; most of a dump is older). They go through the same code as EDDN's `commodity/3`, `outfitting/2` and `shipyard/2` messages, so a newer EDDN report wins. Spansh has no mean prices, demand or supply levels (brackets) or producer and consumer flags, so those rows have none until EDDN replaces them; the galactic average price that black market searches show ignores them.

Not included: conflicts and faction happiness (Spansh doesn't have them; EDDN fills them in as players visit), installations (see below), history before the dump, fleet carriers, other megaships (stronghold carriers, detention and rescue ships, The Gnosis, and prison megaship systems, which have no BGS) and colonisation construction sites. Details are in [docs/design/spansh-import.md](../design/spansh-import.md).

### Installations

Installations (listening posts, relay stations and the other orbital installations without docking) aren't in any Spansh dump. Spansh's typeless body stations are surface settlements, not installations. The EDDN listener records them as players fly:

- from **FSS signal scans** (EDDN's `fsssignaldiscovered` schema), which name every installation in the system. Signals come in a few at a time as they come into range, so a system fills in over several visits;
- from **conflicts**, whose stakes name an installation and the faction that owns it. An installation seen only as a stake is listed as not identified, since the stake could also be a settlement Elite BGS doesn't know yet.

Neither source gives an installation's owner except a conflict, so most installations show no owner until a war or election is fought over them. A freshly seeded database has none; expect thousands within a few days of EDDN traffic.

## Steps

1. **Set up the database and configuration** as in [CONTRIBUTING.md](../../CONTRIBUTING.md): PostgreSQL, `.env`, and `npm run db:migrate` from the repository root, which creates the tables and the default `configs` row.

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

   `unmapped values` should be empty. If Frontier has added a government, economy, state, station type or service since the importer was written, add it to the tables in `eddn_listener/src/spansh/convert.ts`; records with unknown values are skipped, never stored.

4. **Import**, one process per CPU core you can spare, each with its own shard:

   ```console
   for k in 0 1 2 3 4 5 6 7; do
     npm run import:spansh -- --file ~/spansh/galaxy_populated.json.gz --shard $k/8 > import-$k.log 2>&1 &
   done
   wait
   ```

   Each process prints its progress every 30 seconds (`--report-every`) and a summary at the end, and exits non-zero if the listener failed on any record. The EDDN listener can keep running during the import: newer data always wins.

5. **Run it a second time** the same way. Systems and stations already imported are skipped quickly. The second pass imports the stations whose owning faction was first met in a system that another shard hadn't reached yet (counted as `station-system-or-faction-unknown` in the first pass's rejections), and retries the records counted as `listener errors`: shards updating the same big faction at once can deadlock, and a message is retried only three times. If the second pass still reports a few `listener errors`, run just those shards again.

   About 4,000 `station-system-or-faction-unknown` rejections remain after the second pass, and that is expected. Those stations are owned by something that isn't a BGS faction in any system, mostly Brewer Corporation's colonisation facilities and stations run by Powerplay leaders or the Pilots' Federation.

## Time and disk space

Measured with the December 2026 dump on a 16-thread desktop under WSL, with 8 shards of `--concurrency 2` and the EDDN listener running. The timings were taken while Elite BGS still stored its data in MongoDB; the import does the same work through the same listener on PostgreSQL.

- The first pass took about 3 hours. About 270 of 160,000 systems failed with write conflicts and were picked up by the second pass.
- The database ends up with about 1.9 GB in PostgreSQL, indexes included, most of it stations and station history. (MongoDB held the same data in 0.9 GB with its compression.) EDDN then adds history every day. Figures for a production host are in [deploy.md](deploy.md#disk-space).
- The dump itself is 4.8 GB and stays compressed.

## Re-running later

The import is safe to repeat with a newer dump: a system or station is only written when the dump is newer than what the database has. It doesn't delete anything, so systems that have since lost their population stay as they were.

## Adding markets to a seeded database

Markets, outfitting and shipyards older than 30 days aren't kept, so a database seeded some time ago has them only for stations visited since. To add the recent ones from a fresh dump without importing systems and stations again:

```sh
cd eddn_listener
for k in 0 1 2 3; do
  npm run import:spansh -- --file ~/spansh/galaxy_populated.json.gz --markets-only --shard $k/4 > markets-$k.log 2>&1 &
done
wait
```

The summary's `stored` line counts what was written. `market-too-old` and the like in `listener rejections` are the reports older than 30 days, and `*-not-newer` the stations EDDN has reported since. Only stations already in the database get a market (`market-station-unknown` otherwise).

## Adding PowerPlay values to a seeded database

A database seeded before PowerPlay values were stored (migration `0007_systems_powerplay`) has them only for systems visited since. Fill in the rest from a dump without re-importing everything:

```sh
cd eddn_listener
for k in 1 2 3 4; do
  npm run import:spansh -- --file ~/spansh/galaxy_populated.json.gz --powerplay-only --shard $k/4 > powerplay-$k.log 2>&1 &
done
wait
```

It updates only the PowerPlay columns of systems already in the database, and only where the dump's PowerPlay timestamp is newer than what is stored. It writes no history. With the December 2026 dump it took about 9 minutes with 4 shards and filled in about 157,000 systems. PowerPlay changes every Thursday at 07:00 UTC, so use a dump taken since the last cycle.

## Adding settlements to a database seeded earlier

A database seeded before settlements without a type were imported (application version 9.0.0 development builds before [#82](https://github.com/vanderaj/elitebgs/pull/82)) lacks about 110,000 surface settlements that no player has visited since. Run the import again, with both passes, as in steps 4 and 5. Systems and stations already stored are skipped, since the dump isn't newer than they are, so only the missing settlements are written.

## Existing databases

A site that still runs on MongoDB moves its data across with the migration tool instead: see [migrate-from-mongodb.md](migrate-from-mongodb.md). Seed after moving, not before: the tool copies only into an empty database.
