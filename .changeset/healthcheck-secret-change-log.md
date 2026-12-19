---
"@checkstack/healthcheck-backend": minor
"@checkstack/catalog-common": minor
---

Health-check changes that only touch a secret now appear in the change log, with secret reference names only (never values). `SystemSignalsSlot` is marked `@deprecated` (it is a published extension point, so its fillers stay).
