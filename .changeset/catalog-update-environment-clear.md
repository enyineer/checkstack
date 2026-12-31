---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": patch
---

`catalog.updateEnvironment` can now clear an environment's `description` and `metadata`: pass `null` (metadata is stored as the empty `{}`), exactly like `catalog.updateSystem`. Omitting a field still leaves it unchanged. The input is only widened, so existing callers keep working. The environment editor now sends `null` when the description is emptied, so blanking it actually clears it.
