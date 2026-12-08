---
"@checkstack/triage-common": minor
---

Add `reference` to triage issues, `incidentReference` to wall tiles, the `searchWallLinkSystems` procedure, the per-client wall-link probe limit constants and the shared `isQualifiedRuleGranted` helper.

BREAKING CHANGES: `WallTile` now requires `incidentReference` (`string | null`); fixtures that build wall tiles must set it.
