---
"@checkstack/catalog-common": minor
"@checkstack/incident-backend": patch
"@checkstack/incident-common": patch
"@checkstack/maintenance-backend": patch
"@checkstack/maintenance-common": patch
"@checkstack/slo-backend": patch
"@checkstack/slo-common": patch
---

Private systems now hide their incidents, maintenances and SLOs from callers who cannot read any linked system. Adds `filterIdsBySystemVisibility` and `canSeeBySystemVisibility` to catalog-common.
