---
"@checkstack/dependency-common": minor
"@checkstack/dependency-frontend": minor
---

Dependency editor on the shared form controls.

- The target system picker searches only systems you can manage, leaving out this system and the ones it already depends on, instead of loading every system.
- Impact, scope check and scope environment use labelled selects (`IMPACT_TYPE_LABELS`), and each scope row shows its own error.
- Creating or updating a dependency rejects two scope cells that watch the same check and environment, with the path of the duplicate, so the AI dry run reports it too (`duplicateScopeCellIndexes`).
