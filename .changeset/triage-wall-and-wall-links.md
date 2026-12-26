---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": minor
"@checkstack/common": minor
---

Wall screen for Home and anonymous wall links.

- `triage.getWall`: a wall snapshot for the signed-in caller (KPIs, one tile per system with state, duration and a 6-hour heartbeat strip, problems first, at most 200). Home renders it in kiosk mode (`/?kiosk`), forced dark, with a live clock, "Updated Xs ago" / "Paused at" freshness, and a "Session expired" state.
- New `triageTimelineExtensionPoint`: domain plugins contribute per-system status strips (health checks: run history; maintenances: windows and the next start within 24 h). Gated per principal like issue sources.
- `TriageSystemDirectory` gains optional `listReadableSystemIds` and `listSystemIdsForTeams`.
- Wall links: `createWallLink` (AI-excluded), `listWallLinks`, `revokeWallLink` and the public `getWallLinkSnapshot` (`POST`, token in the body). Tokens are `ckwall_<id>_<secret>`, stored as a SHA-256 hash and carried in the URL fragment. The scope (systems or the creator's teams) is frozen and authorized at create time against what the creator can read; the anonymous reader returns a public-safe snapshot (names, statuses, durations, counts, strips; opaque tile keys). Optional expiry, `lastUsedAt`, a per-link rate limit of 30 reads a minute, at most 100 active links, and revocation of a deleted user's links.
- New access rules `triage.wall-link.manage` ("Create and revoke wall links") and `triage.wall.read` (default, public).
- New table `triage_wall_links` (migration).
- Settings > Organization > Wall links (`/settings/wall-links`, `wallLinksSettingsPage`), registered for the command palette and `command.findSettings`; the anonymous wall page is `/triage/wall`.
- `@checkstack/common`: `"triage"` is added to `RESERVED_MOUNTS["/settings"]` so triage can mount its settings page.

State and scale: (1) wall links, the rate-limit window and `last_used_at` live in `triage_wall_links` in Postgres; the wall itself derives on read from the shared issue cache and the domain tables; (2) the rate-limit counter and `last_used_at` are updated in one atomic `UPDATE ... RETURNING` per read, so every pod enforces the same limit and reads the same values; (3) not duplicated.
