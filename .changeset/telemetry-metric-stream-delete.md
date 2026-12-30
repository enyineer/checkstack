---
"@checkstack/metricstream-backend": patch
---

Deleting a metric stream also removes data that another pod was still writing,
and a deleted stream no longer raises silence events. Data left behind by earlier
deletions is removed automatically.
