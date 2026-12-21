-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- Search anywhere in a name (the contains filter, upstream issue #239): name_lower LIKE '%text%'
-- needs trigram indexes, from the pg_trgm extension (part of PostgreSQL's contrib, and trusted,
-- so the database's owner can install it).
--
-- An extension exists once per database, in one schema. Where it is missing it goes in public,
-- not the schema these tables are in, so that dropping a schema (tests use one per package)
-- can't drop the extension and every other schema's indexes with it. Where it is already
-- installed, in whatever schema, the indexes use that. On a shared database where the role may
-- not create it, a database administrator runs CREATE EXTENSION pg_trgm first.
DO $$
DECLARE
    trgm text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
        CREATE EXTENSION pg_trgm SCHEMA public;
    END IF;
    SELECT n.nspname INTO trgm
      FROM pg_extension e
      JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'pg_trgm';
    EXECUTE format('CREATE INDEX factions_name_lower_trgm ON factions USING gin (name_lower %I.gin_trgm_ops)', trgm);
    EXECUTE format('CREATE INDEX systems_name_lower_trgm ON systems USING gin (name_lower %I.gin_trgm_ops)', trgm);
    EXECUTE format('CREATE INDEX stations_name_lower_trgm ON stations USING gin (name_lower %I.gin_trgm_ops)', trgm);
END
$$;
