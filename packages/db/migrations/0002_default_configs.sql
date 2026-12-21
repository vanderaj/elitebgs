-- Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
-- SPDX-License-Identifier: Apache-2.0
--
-- The settings row every installation needs: the listener rejects every message until
-- whitelisted_software has an entry. Edit it in place afterwards (docs/ops/install.md).

INSERT INTO configs (time_offset, guild_id, admin_channel_id, user_role_id, blacklisted_software,
                     version_software, whitelisted_software)
VALUES (
    60000,
    '', '', '',
    '{}',
    -- Minimum version per tool: the release that was current on 2026-06-20 (six months before
    -- the list was computed, 2026-12-20, from a 30-minute EDDN sample and each tool's GitHub
    -- releases). Names must match softwareName exactly (case-insensitive). Tools not listed are
    -- accepted at any version.
    '[{"name": "E:D Market Connector [Windows]", "version": "6.1.2"},
      {"name": "E:D Market Connector [Linux]", "version": "6.1.2"},
      {"name": "EDDiscovery", "version": "19.1.6"},
      {"name": "EDDI", "version": "5.0.2"},
      {"name": "EDO Materials Helper", "version": "3.11.1"},
      {"name": "EDDLite", "version": "3.3.0"}]',
    -- '.*' accepts every tool (subject to the minimum versions above)
    '{".*"}'
)
ON CONFLICT (singleton) DO NOTHING;
