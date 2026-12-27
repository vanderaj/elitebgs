-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- Squadron planning: the factions a website user supports and the factions they work against,
-- each a list of { id, name, name_lower } like the monitored lists. One supported faction may
-- carry "primary": true. The website turns them into suggested actions; the backend checks the
-- limits (a primary and ten more supported, ten against, no faction on both lists).
--
-- Columns with a constant default: instant, without rewriting the table.
ALTER TABLE users
    ADD COLUMN supported_factions jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN enemy_factions jsonb NOT NULL DEFAULT '[]';
