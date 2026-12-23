# Moving a site from MongoDB to PostgreSQL

Elite BGS used to store its data in MongoDB and now stores it in PostgreSQL. This guide moves an existing site's data across with the migration tool, `tools/mongo-to-postgres`. A new site doesn't need it: follow [deploy.md](deploy.md).

The tool copies every collection into the PostgreSQL tables and keeps every record's id, so links and API clients that use ids keep working. It only reads from MongoDB. It writes into an empty PostgreSQL database and refuses one that already has data, so it can't merge into or overwrite a live database.

## What it copies, and what changes

| MongoDB collection | PostgreSQL table | Notes |
| --- | --- | --- |
| `ebgssystemv5` | `systems` | |
| `ebgsfactionv5` | `factions`, `faction_presence` | each faction's presence list becomes one row per system, in the same order |
| `ebgsstationv5` | `stations` | services are kept as their names |
| `ebgshistorysystemv5`, `ebgshistoryfactionv5`, `ebgshistorystationv5` | `system_history`, `faction_history`, `station_history` | |
| `ticktimesv4` | `ticks` | |
| `configs` | `configs` | replaces the default row |
| `ebgsusers` | `users` | accounts and what they monitor |
| `sessions` | not copied | everyone signs in again |

Along the way it:

- **drops fields the schema no longer has**: `__v`, `eddb_id`, the `systems` lists old faction history entries carried, and names stored beside an id (they come from the record the id points to);
- **merges duplicate records**: two systems with one system address, two factions with one name or two stations with one market id (possible in databases from before December 2026, which had no unique keys). The record updated last survives, under its own id, and every reference and history entry of the other moves to it;
- **skips what points at nothing**: history and faction presences of systems, factions or stations that no longer exist. A station whose system is missing is kept, without a system;
- **adds `left` entries** to faction history: each time a faction disappeared from a system's faction list in the system history, it gets a last entry there with `left: true`, influence 0 and no states, as the listener now writes when a faction leaves. Entries already recorded are not repeated;
- **counts the rest**: any field it doesn't know, and any document missing a required value (a name, a system address, a market id, a time), is counted in the report, never stored.

API responses no longer carry `__v` (see the [API changelog](../../openapi/CHANGELOG.md)). Otherwise the data reads back the same.

## Before you start

- **Release**: the PostgreSQL release, built as in [deploy.md](deploy.md#3-build-a-release). Its tarball includes the tool.
- **PostgreSQL**: installed on the host (or wherever the site's database will be) with the `elitebgs` role and an empty `elite_bgs` database, as in [deploy.md step 1](deploy.md#1-prepare-the-host). On a server other applications use too, see [Sharing a PostgreSQL server](deploy.md#sharing-a-postgresql-server).
- **Disk**: the PostgreSQL copy takes about 1.9 GB for a database seeded from Spansh (MongoDB's own figure for the same data was 0.9 GB with its default compression). The MongoDB data stays until you remove it.
- **Time**: about 5 minutes for a database seeded from Spansh (160,000 systems, 600,000 stations, 1.5 million history entries) on a 16-thread desktop with both databases local. The copy goes one table at a time in batches, so time grows with the history the site has kept.
- **A MongoDB backup**: `mongodump --gzip --archive=elite_bgs-before-postgres.gz`. The tool doesn't change MongoDB, but this is the way back if anything goes wrong later.
- **A MongoDB user that can read** `elite_bgs` (the old application user will do; `read` is enough).

## Steps

Run these on the host as root, with the new release unpacked but not yet live. The paths assume the release was unpacked by `deploy.sh` or by hand into `/opt/elitebgs/releases/<release>`.

1. **Stop the writers**, so nothing changes during the copy. The website can stay up, reading from MongoDB, until the switch:

   ```sh
   systemctl stop elitebgs-eddn-listener elitebgs-tick-listener
   ```

   EDDN messages sent while they are stopped are lost, as in any outage. Players' next visits fill the gaps.

2. **Create the tables** in the empty database:

   ```sh
   cd /opt/elitebgs/releases/<release>/packages/db
   sudo -u elitebgs env ELITEBGS_SKIP_DOTENV=true POSTGRES_URL='postgresql:///elite_bgs?host=/run/postgresql' \
     node src/cli.ts migrate
   ```

3. **Do a dry run.** It reads and converts everything and writes nothing, and its report shows what the real copy will do:

   ```sh
   cd /opt/elitebgs/releases/<release>/tools/mongo-to-postgres
   sudo -u elitebgs env ELITEBGS_SKIP_DOTENV=true \
     POSTGRES_URL='postgresql:///elite_bgs?host=/run/postgresql' \
     MONGO_URL='mongodb://127.0.0.1:27017/elite_bgs?authSource=elite_bgs&directConnection=true' \
     MONGO_USER=elitebgs MONGO_PASSWORD='<the MongoDB password>' \
     node src/cli.ts --dry-run --report /tmp/dry-run.json
   ```

   (The password on the command line is visible to other users of the host while it runs. On a host where that matters, put the `MONGO_*` and `POSTGRES_*` lines in a file readable only by root, and run the tool with `env $(cat that-file) node src/cli.ts ...` instead.)

4. **Read the report** (see [Reading the report](#reading-the-report)). Duplicates, orphans and `left` entries are expected in an old database; unknown fields and invalid documents are worth a look first.

5. **Copy**, the same command without `--dry-run`:

   ```sh
   sudo -u elitebgs env ... node src/cli.ts --report /var/backups/elitebgs/mongo-to-postgres.json
   ```

   It prints its progress per table and the report at the end, and exits non-zero on any error. If it fails part way, drop and recreate the database (`sudo -u postgres dropdb elite_bgs && sudo -u postgres createdb --owner elitebgs elite_bgs`) and start again from step 2: it never copies into a database that already has data.

6. **Check a few things** in PostgreSQL against what the site showed before:

   ```sh
   sudo -u elitebgs psql elite_bgs -c "SELECT (SELECT count(*) FROM systems) AS systems, (SELECT count(*) FROM factions) AS factions, (SELECT count(*) FROM stations) AS stations, (SELECT max(time) FROM ticks) AS last_tick"
   sudo -u elitebgs psql elite_bgs -c 'TABLE configs'
   ```

7. **Configure and deploy.** Replace the `MONGO_*` settings in `/etc/elitebgs/<service>.env` and `/etc/elitebgs/credentials/<service>.env` with `POSTGRES_URL` for every service (see [deploy.md step 2](deploy.md#2-configure-the-services)), then deploy the release as usual. The deploy finds no migrations pending and switches; the listeners start again with it.

   ```sh
   /opt/elitebgs/bin/deploy.sh --url https://elitebgs.example/ /tmp/elitebgs-<version>-<commit>.tar.gz
   ```

   The systemd units in the new release order the services after `postgresql.service`; run `deploy/scripts/install.sh` from the release again (with the options you first used) to install them.

8. **Backfill from a Spansh dump.** No old Elite BGS site has followed the game for a long time, so its data stops when its listener stopped: no systems colonised since, no new stations or settlements, and station types from before Odyssey. Import a current Spansh dump into the moved database as a new site would, with the EDDN listener running (newer data always wins, so nothing the site recorded is overwritten by older data, and the copied history stays):

   ```sh
   cd /opt/elitebgs/current/eddn_listener
   for k in 0 1 2 3; do
     sudo -u elitebgs env ELITEBGS_SKIP_DOTENV=true POSTGRES_URL='postgresql:///elite_bgs?host=/run/postgresql' \
       node src/spansh/import.ts --file /var/tmp/galaxy_populated.json.gz --shard $k/4 > /var/tmp/import-$k.log 2>&1 &
   done
   wait
   ```

   Run it twice, as [seeding.md](seeding.md#steps) explains, and download the dump as in its step 2 (into a directory `elitebgs` can read, such as `/var/tmp`; delete it afterwards). The import needs a lot of CPU for a few hours: on a small VPS use fewer shards and expect it to take longer, or run the copy and the import on a development machine and move the result across as in [deploy.md](deploy.md#seeding-the-database). `eddn_listener/test/replay.test.ts` ("backfilling a moved site from a Spansh dump") checks that an older dump leaves a record alone and a newer one updates its type and adds the missing stations and settlements.

   Installations aren't in the dump; EDDN brings them in as players fly ([seeding.md](seeding.md#installations)).

9. **Afterwards**: everyone signs in to the website again (sessions are not copied). Keep the MongoDB backup until you are sure. When you are, stop and disable MongoDB (`systemctl disable --now mongod`) and remove it and its data.

To go back before step 7, start the listeners again: the old release still runs on MongoDB, which hasn't changed. After step 7, roll back with `rollback.sh`, restore the old `MONGO_*` settings, and start the listeners; data the PostgreSQL release recorded in the meantime is not carried back.

## Reading the report

The tool prints a report as JSON (and writes it to the `--report` file). For example:

```json
{
  "tables": {
    "systems": { "read": 162043, "written": 162043, "duplicates": 0, "orphans": 0 },
    "faction_presence": { "read": 2, "written": 0, "duplicates": 0, "orphans": 2 }
  },
  "duplicatePresences": 0,
  "stationsWithoutSystem": 0,
  "leftEntries": { "derived": 1234, "skippedUnknownFaction": 0 },
  "conversion": { "unknownFields": {}, "invalid": {} },
  "seconds": 600
}
```

- `read`, `written`: documents read from MongoDB and rows written. For `faction_history`, `written` includes the derived `left` entries.
- `duplicates`: records left out because another record has the same key (the newer one is kept), or a repeated tick time or Discord user.
- `orphans`: history entries or presences whose system, faction or station is gone, left out.
- `duplicatePresences`: presence lists that named one system twice; the first is kept.
- `stationsWithoutSystem`: stations kept with no system, because theirs is gone.
- `leftEntries.derived`: `left` entries added from system history; `skippedUnknownFaction`: retreats of factions the database has no record of.
- `conversion.unknownFields`: fields the tool doesn't know, per collection, with how many documents had them. They are not copied. A field written by a newer or modified version of Elite BGS shows up here: decide whether it matters before going on.
- `conversion.invalid`: documents left out because a required value was missing.

## Settings

The tool reads the same settings as the services, from the environment (or the repository's `.env` on a development machine):

| Setting | |
| --- | --- |
| `POSTGRES_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_SCHEMA` | the target, as for the services |
| `MONGO_URL` | the MongoDB database to copy, e.g. `mongodb://127.0.0.1:27017/elite_bgs` (add `authSource` and `directConnection=true` as the old services had them) |
| `MONGO_USER`, `MONGO_PASSWORD` | a user that can read it, unless the URL needs none |

Options: `--dry-run` (read and convert, write nothing), `--report <file>` (also write the report there), `--batch <n>` (rows per insert, default 1000).

On a development machine, from the repository root: `npm run db:migrate`, then `npm start -w tools/mongo-to-postgres -- --dry-run`.
