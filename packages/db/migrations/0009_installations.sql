-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- Installations: orbital BGS assets that can't be docked at (Phoenix Park, Empyrean
-- Transmittal Hub), so they have no market id and never send a Docked message. Factions fight
-- wars and elections over them like stations, so conflicts need them. The listener learns their
-- names from EDDN's FSSSignalDiscovered (signal type Installation) and from conflict stakes.
--
-- The owner is often unknown: only a conflict names it (the side whose stake it is), since
-- data link scans and authority ships never reach EDDN. No history table: an owner changes
-- only through a conflict, which the system history already records.
--
-- A new table: no lock on anything that exists.
CREATE TABLE installations (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    name text NOT NULL,
    name_lower text NOT NULL,
    system_id object_id NOT NULL REFERENCES systems ON DELETE CASCADE,
    controlling_minor_faction_id object_id REFERENCES factions ON DELETE SET NULL,
    -- the time of the message the owner came from: an older message never replaces it
    controlling_minor_faction_updated_at timestamptz,
    -- how the listener has seen it: 'signal' (FSSSignalDiscovered) and 'conflict' (a stake)
    seen_in text[] NOT NULL DEFAULT '{}',
    first_seen timestamptz NOT NULL,
    last_seen timestamptz NOT NULL,
    UNIQUE (system_id, name_lower)
);
CREATE INDEX installations_controlling_minor_faction_id ON installations (controlling_minor_faction_id);
CREATE INDEX installations_name_lower ON installations (name_lower text_pattern_ops);
