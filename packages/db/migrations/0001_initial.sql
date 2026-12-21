-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- The Elite BGS schema (PostgreSQL 17 or later).
--
-- Each kind of record has a current-state table (systems, factions, stations, and the
-- faction_presence that links factions to systems) and an append-only history table. The
-- eddn_listener is the only writer of game data; the backend only reads it.
--
-- Record ids are 24 hex characters, the format the API has always used (they were MongoDB
-- ObjectIds), so migrated databases keep every id and links keep working. New rows get
-- one from new_object_id(). The id column is called _id because that is the API's name for
-- it: rows map to API documents without renaming.
--
-- Lists that the API only stores and returns (states, conflicts, aliases, economies) are
-- jsonb, in the shape the API returns. Station services are a text array of names: the API
-- derives name_lower from them, which keeps station rows a third of the size.

-- --- Ids

CREATE DOMAIN object_id AS text CHECK (VALUE ~ '^[0-9a-f]{24}$');

-- Like a MongoDB ObjectId: 4 bytes of seconds since the epoch, then 8 bytes from a counter.
-- They sort by creation time (to the second), and within a second in creation order.
CREATE SEQUENCE object_id_counter;

CREATE FUNCTION new_object_id() RETURNS object_id
    LANGUAGE sql VOLATILE PARALLEL SAFE
    RETURN lpad(to_hex(floor(extract(epoch FROM clock_timestamp()))::bigint), 8, '0')
        || lpad(to_hex(nextval('object_id_counter')), 16, '0');

-- --- Systems

CREATE TABLE systems (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    name text NOT NULL,
    name_lower text NOT NULL,
    -- earlier names of a renamed system: [{ name, name_lower }]
    name_aliases jsonb NOT NULL DEFAULT '[]',
    x double precision,
    y double precision,
    z double precision,
    -- the game's system address: one record per system
    system_address bigint NOT NULL UNIQUE,
    population bigint,
    government text,
    allegiance text,
    state text,
    security text,
    primary_economy text,
    secondary_economy text,
    -- only on records imported before 2021
    needs_permit boolean,
    reserve_type text,
    controlling_minor_faction_cased text,
    controlling_minor_faction text,
    controlling_minor_faction_id object_id,
    -- the factions and conflicts the system last reported: [{ faction_id, name, name_lower }]
    -- and [{ type, status, faction1, faction2 }]. They can disagree with faction_presence,
    -- which comes from the factions' side.
    factions jsonb NOT NULL DEFAULT '[]',
    conflicts jsonb NOT NULL DEFAULT '[]',
    updated_at timestamptz
);
-- text_pattern_ops serves both equality and the API's beginsWith (LIKE 'abc%')
CREATE INDEX systems_name_lower ON systems (name_lower text_pattern_ops);
CREATE INDEX systems_government ON systems (government);
CREATE INDEX systems_allegiance ON systems (allegiance);
CREATE INDEX systems_state ON systems (state);
CREATE INDEX systems_security ON systems (security);
CREATE INDEX systems_primary_economy ON systems (primary_economy);
CREATE INDEX systems_secondary_economy ON systems (secondary_economy);
CREATE INDEX systems_controlling_minor_faction ON systems (controlling_minor_faction);
CREATE INDEX systems_controlling_minor_faction_id ON systems (controlling_minor_faction_id);
CREATE INDEX systems_updated_at ON systems (updated_at);
-- systems near another (the API's reference system and distance filters)
CREATE INDEX systems_coordinates ON systems (x, y, z);
-- systems with a faction (the API's faction and factionId filters)
CREATE INDEX systems_factions ON systems USING gin (factions jsonb_path_ops);

CREATE TABLE system_history (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    system_id object_id NOT NULL REFERENCES systems ON DELETE CASCADE,
    updated_at timestamptz NOT NULL,
    updated_by text,
    population bigint,
    government text,
    allegiance text,
    state text,
    security text,
    controlling_minor_faction_cased text,
    controlling_minor_faction text,
    controlling_minor_faction_id object_id,
    factions jsonb NOT NULL DEFAULT '[]',
    conflicts jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX system_history_system_time ON system_history (system_id, updated_at);

-- --- Factions

CREATE TABLE factions (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    name text NOT NULL,
    -- one record per faction name
    name_lower text NOT NULL,
    government text,
    allegiance text,
    -- only on records imported before 2021
    home_system_name text,
    is_player_faction boolean,
    updated_at timestamptz,
    CONSTRAINT factions_name_lower_key UNIQUE (name_lower)
);
-- (the unique constraint's index serves equality; this one serves beginsWith)
CREATE INDEX factions_name_lower_prefix ON factions (name_lower text_pattern_ops);
CREATE INDEX factions_government ON factions (government);
CREATE INDEX factions_allegiance ON factions (allegiance);
CREATE INDEX factions_updated_at ON factions (updated_at);

-- A faction's presence in a system: its influence and states there
CREATE TABLE faction_presence (
    faction_id object_id NOT NULL REFERENCES factions ON DELETE CASCADE,
    system_id object_id NOT NULL REFERENCES systems ON DELETE CASCADE,
    -- the order the faction arrived in its systems: the API lists presences in this order
    position bigint GENERATED BY DEFAULT AS IDENTITY,
    system_name text,
    system_name_lower text,
    state text,
    influence double precision,
    happiness text,
    -- [{ state }], [{ state, trend }], [{ state, trend }]
    active_states jsonb NOT NULL DEFAULT '[]',
    pending_states jsonb NOT NULL DEFAULT '[]',
    recovering_states jsonb NOT NULL DEFAULT '[]',
    -- [{ type, status, opponent_name, opponent_name_lower, opponent_faction_id, station_id, stake, stake_lower, days_won }]
    conflicts jsonb NOT NULL DEFAULT '[]',
    updated_at timestamptz,
    PRIMARY KEY (faction_id, system_id)
);
CREATE INDEX faction_presence_system ON faction_presence (system_id);
CREATE INDEX faction_presence_system_name ON faction_presence (system_name_lower);
CREATE INDEX faction_presence_position ON faction_presence (faction_id, position);

-- History entries hold one system's data each. When a faction leaves a system, its history
-- there ends with an entry marked left (influence 0, state none, no states).
CREATE TABLE faction_history (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    faction_id object_id NOT NULL REFERENCES factions ON DELETE CASCADE,
    system_id object_id NOT NULL REFERENCES systems ON DELETE CASCADE,
    -- the system's name when the entry was recorded
    system text,
    system_lower text,
    updated_at timestamptz NOT NULL,
    updated_by text,
    state text,
    influence double precision,
    happiness text,
    active_states jsonb NOT NULL DEFAULT '[]',
    pending_states jsonb NOT NULL DEFAULT '[]',
    recovering_states jsonb NOT NULL DEFAULT '[]',
    conflicts jsonb NOT NULL DEFAULT '[]',
    "left" boolean
);
CREATE INDEX faction_history_faction_time ON faction_history (faction_id, updated_at);
CREATE INDEX faction_history_system_time ON faction_history (system_id, updated_at);

-- --- Stations

CREATE TABLE stations (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    name text NOT NULL,
    name_lower text NOT NULL,
    name_aliases jsonb NOT NULL DEFAULT '[]',
    -- the game's market id: one record per station
    market_id bigint NOT NULL UNIQUE,
    type text,
    system text,
    system_lower text,
    system_id object_id REFERENCES systems ON DELETE SET NULL,
    government text,
    economy text,
    -- [{ name, proportion }]
    all_economies jsonb NOT NULL DEFAULT '[]',
    allegiance text,
    state text,
    distance_from_star double precision,
    controlling_minor_faction_cased text,
    controlling_minor_faction text,
    controlling_minor_faction_id object_id,
    -- service names; the API returns [{ name, name_lower }]
    services text[] NOT NULL DEFAULT '{}',
    updated_at timestamptz
);
CREATE INDEX stations_name_lower ON stations (name_lower text_pattern_ops);
CREATE INDEX stations_system_lower ON stations (system_lower);
CREATE INDEX stations_system_id ON stations (system_id);
CREATE INDEX stations_type ON stations (type);
CREATE INDEX stations_government ON stations (government);
CREATE INDEX stations_economy ON stations (economy);
CREATE INDEX stations_allegiance ON stations (allegiance);
CREATE INDEX stations_state ON stations (state);
CREATE INDEX stations_controlling_minor_faction ON stations (controlling_minor_faction);
CREATE INDEX stations_updated_at ON stations (updated_at);

CREATE TABLE station_history (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    station_id object_id NOT NULL REFERENCES stations ON DELETE CASCADE,
    updated_at timestamptz NOT NULL,
    updated_by text,
    type text,
    government text,
    allegiance text,
    state text,
    controlling_minor_faction_cased text,
    controlling_minor_faction text,
    controlling_minor_faction_id object_id,
    services text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX station_history_station_time ON station_history (station_id, updated_at);

-- --- Ticks (from tick.edcd.io; tick_listener is the only writer)

CREATE TABLE ticks (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    -- when the tick happened: one row per tick
    time timestamptz NOT NULL UNIQUE,
    -- when the row was written (backfilled ticks are written long after they happened)
    updated_at timestamptz
);

-- --- Settings: one row

CREATE TABLE configs (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton),
    -- the Discord server, its admin channel and the role guild_bot gives members
    guild_id text,
    admin_channel_id text,
    user_role_id text,
    -- EDDN software filters (regular expressions), and minimum versions [{ name, version }]
    blacklisted_software text[] NOT NULL DEFAULT '{}',
    version_software jsonb NOT NULL DEFAULT '[]',
    whitelisted_software text[] NOT NULL DEFAULT '{}',
    -- how old (ms) a message may be and still be accepted
    time_offset bigint NOT NULL DEFAULT 0
);

-- --- Website users and their login sessions

CREATE TABLE users (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    -- the Discord user id
    id text NOT NULL UNIQUE,
    username text,
    avatar text,
    discriminator text,
    access text NOT NULL DEFAULT 'NORMAL' CHECK (access IN ('NORMAL', 'BANNED', 'ADMIN')),
    -- what the user monitors: [{ id, name, name_lower }]
    factions jsonb NOT NULL DEFAULT '[]',
    systems jsonb NOT NULL DEFAULT '[]',
    stations jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX users_username ON users (lower(username) text_pattern_ops);
CREATE INDEX users_id_prefix ON users (id text_pattern_ops);

-- express-session's store (connect-pg-simple's layout)
CREATE TABLE sessions (
    sid text PRIMARY KEY,
    sess json NOT NULL,
    expire timestamptz NOT NULL
);
CREATE INDEX sessions_expire ON sessions (expire);
-- ending every session of one Discord user (a banned or deleted account)
CREATE INDEX sessions_user ON sessions ((sess -> 'passport' ->> 'user'));
