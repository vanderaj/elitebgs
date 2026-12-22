-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- PowerPlay: each system's controlling power, the powers present, its PowerPlay state
-- (exploited, fortified, stronghold or unoccupied), the control progress, reinforcement and
-- undermining totals, and in an unoccupied system each power's acquisition progress
-- ([{ power, progress }], progress as a fraction of the points to acquire it). Current values
-- only: PowerPlay changes weekly (Thursday 07:00 UTC) and its history isn't kept.
-- powerplay_updated_at is when these were last reported (as the message's time).
--
-- Nullable columns and constant defaults: instant, without rewriting the table.
ALTER TABLE systems
  ADD COLUMN controlling_power text,
  ADD COLUMN powers text[] NOT NULL DEFAULT '{}',
  ADD COLUMN powerplay_state text,
  ADD COLUMN powerplay_control_progress double precision,
  ADD COLUMN powerplay_reinforcement integer,
  ADD COLUMN powerplay_undermining integer,
  ADD COLUMN powerplay_conflict_progress jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN powerplay_updated_at timestamptz;

-- The PowerPlay lists start from one power's controlled systems, or from the unoccupied ones
CREATE INDEX systems_powerplay ON systems (powerplay_state, controlling_power) WHERE powerplay_state IS NOT NULL;
