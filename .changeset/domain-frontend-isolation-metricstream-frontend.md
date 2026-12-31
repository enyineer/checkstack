---
"@checkstack/metricstream-frontend": patch
---

Stop depending on `@checkstack/catalog-frontend`: the "Linked systems" section renders telemetry's `StreamSystemLinksSlot`, and the linked-streams card and environment column come from `@checkstack/telemetry-frontend`.
