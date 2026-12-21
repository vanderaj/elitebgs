-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- Expansion targets (upstream issue #109) look up the systems a faction has retreated from: its
-- faction_history entries marked left. A partial index holds only those few rows, so the lookup
-- stays quick for factions with hundreds of thousands of history entries.
CREATE INDEX faction_history_retreats ON faction_history (faction_id, system_id) WHERE "left";
