-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- Installation owners reported by commanders. EDDN names an installation's owner only when a
-- conflict stakes it, so logged-in commanders can set it to one of the factions now in its
-- system. The newest report wins, whichever kind it is: a commander's change counts as
-- reported when it was made, and a conflict message newer than that replaces it.
--
-- Each commander's change is kept, with who made it and what it replaced, so an administrator
-- can find a mistaken or malicious one and revert it. The public API says only whether a
-- commander or a conflict reported the owner, never who.
--
-- installations is small (thousands of rows): adding a nullable column is instant and the
-- backfill is one quick update. The new table takes no lock on anything that exists.

-- 'conflict' or 'commander': what reported the owner; null while there is none
ALTER TABLE installations
    ADD COLUMN controlling_minor_faction_source text
        CHECK (controlling_minor_faction_source IN ('conflict', 'commander'));
UPDATE installations
    SET controlling_minor_faction_source = 'conflict'
    WHERE controlling_minor_faction_id IS NOT NULL;

CREATE TABLE installation_owner_changes (
    _id object_id PRIMARY KEY DEFAULT new_object_id(),
    installation_id object_id NOT NULL REFERENCES installations ON DELETE CASCADE,
    -- who made the change; kept as null once the account is deleted
    user_id object_id REFERENCES users ON DELETE SET NULL,
    faction_id object_id NOT NULL REFERENCES factions ON DELETE CASCADE,
    -- what the change replaced, so a revert can put it back exactly
    previous_faction_id object_id REFERENCES factions ON DELETE SET NULL,
    previous_updated_at timestamptz,
    previous_source text CHECK (previous_source IN ('conflict', 'commander')),
    changed_at timestamptz NOT NULL DEFAULT now(),
    reverted_at timestamptz,
    reverted_by object_id REFERENCES users ON DELETE SET NULL
);
-- The admin list, newest first, and one installation's changes
CREATE INDEX installation_owner_changes_changed_at ON installation_owner_changes (changed_at DESC, _id DESC);
CREATE INDEX installation_owner_changes_installation_id ON installation_owner_changes (installation_id);
CREATE INDEX installation_owner_changes_user_id ON installation_owner_changes (user_id);
