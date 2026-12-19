---
"@checkstack/triage-common": minor
---

Add `reference` to triage issues, `incidentReference` to wall tiles, the `searchWallLinkSystems` procedure, the per-client wall-link probe limit constants and the shared `isQualifiedRuleGranted` helper.

Not breaking relative to 0.x (new in 1.0): `WallTile` now requires `incidentReference` (`string | null`); fixtures that build wall tiles must set it.
