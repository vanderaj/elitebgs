-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- The stations endpoint's factionId filter (upstream issue #375) looks stations up by their
-- controlling faction's id. The name already has an index (stations_controlling_minor_faction).
CREATE INDEX stations_controlling_minor_faction_id ON stations (controlling_minor_faction_id);
