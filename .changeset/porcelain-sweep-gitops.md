---
"@checkstack/gitops-frontend": patch
---

Porcelain sweep: provider sync health and provenance status render as `StatusBadge` (via `classifySyncHealth`, which now returns a `StatusKind`, and `provenanceStatusToKind`) instead of rounded tone pills; the sync summary tiles are flat cards with `KpiValue`; the provenance rows drop the coloured left stripe; and status icons use the AA-safe status text tokens. The private gradient card recipe and `statusTone` table are removed.
