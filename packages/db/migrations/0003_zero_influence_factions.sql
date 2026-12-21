-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- Factions listed with 0 influence (upstream issue #234). The game lists some factions at 0
-- after they have gone from a system. The listener now leaves out a 0-influence faction unless
-- it controls the system (a new colony's controlling faction can start at 0) or is in a
-- conflict, so the faction counts as having left. This does the same for what was stored
-- before: each such presence ends with a `left` history entry, as the listener writes when a
-- faction leaves, and its 0-influence history entries go.

-- The presences to remove, with when the faction left: its first 0-influence entry after its
-- last real one, or the presence's own time
CREATE TEMPORARY TABLE zero_presence ON COMMIT DROP AS
SELECT p.faction_id,
       p.system_id,
       p.system_name,
       p.system_name_lower,
       coalesce(
           (SELECT min(h.updated_at)
              FROM faction_history h
             WHERE h.faction_id = p.faction_id
               AND h.system_id = p.system_id
               AND h.influence = 0
               AND h."left" IS NOT TRUE
               AND h.updated_at > coalesce((SELECT max(r.updated_at)
                                              FROM faction_history r
                                             WHERE r.faction_id = p.faction_id
                                               AND r.system_id = p.system_id
                                               AND r.influence > 0), '-infinity')),
           p.updated_at,
           now()) AS left_at
  FROM faction_presence p
  JOIN systems s ON s._id = p.system_id
 WHERE p.influence = 0
   AND s.controlling_minor_faction_id IS DISTINCT FROM p.faction_id
   AND NOT EXISTS (SELECT 1
                     FROM jsonb_array_elements(s.conflicts) AS c(conflict)
                    WHERE c.conflict -> 'faction1' ->> 'faction_id' = p.faction_id
                       OR c.conflict -> 'faction2' ->> 'faction_id' = p.faction_id);

-- History entries at 0 influence, other than `left` ones, for factions not controlling the
-- system
DELETE FROM faction_history h
 USING systems s
 WHERE s._id = h.system_id
   AND h.influence = 0
   AND h."left" IS NOT TRUE
   AND s.controlling_minor_faction_id IS DISTINCT FROM h.faction_id;

INSERT INTO faction_history (faction_id, system_id, system, system_lower, updated_at, updated_by,
                             state, influence, happiness, "left")
SELECT faction_id, system_id, system_name, system_name_lower, left_at, 'Elite BGS', 'none', 0, '', true
  FROM zero_presence;

DELETE FROM faction_presence p
 USING zero_presence z
 WHERE p.faction_id = z.faction_id
   AND p.system_id = z.system_id;

-- The systems' own lists of their factions
UPDATE systems s
   SET factions = coalesce((SELECT jsonb_agg(e.ref ORDER BY e.n)
                              FROM jsonb_array_elements(s.factions) WITH ORDINALITY AS e(ref, n)
                             WHERE NOT EXISTS (SELECT 1
                                                 FROM zero_presence z
                                                WHERE z.system_id = s._id
                                                  AND z.faction_id = e.ref ->> 'faction_id')),
                           '[]'::jsonb)
 WHERE s._id IN (SELECT system_id FROM zero_presence);
