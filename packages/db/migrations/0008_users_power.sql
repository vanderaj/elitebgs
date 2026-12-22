-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- The PowerPlay power a website user has pledged to (by name, as the game spells it), or null
-- for none. The website uses it to offer that power's Boom lists; the backend checks the name
-- against the powers it knows.
--
-- A nullable column: instant, without rewriting the table.
ALTER TABLE users ADD COLUMN power text;
