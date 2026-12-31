---
"@checkstack/common": minor
"@checkstack/frontend": minor
"@checkstack/problems-common": minor
---

Problems moves out from under Incidents and becomes its own level-1 entry in the sidebar, between Monitors and Incidents (`IaNodes.problems`, `IA_LEVEL1`). URLs do not change (`/problems`, `/problems/:problemId`), so no redirect is needed. Plugins that listed a route under `IaNodes.incidents` are unaffected.
