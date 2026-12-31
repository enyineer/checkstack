---
"@checkstack/backend-api": minor
"@checkstack/catalog-backend": patch
"@checkstack/catalog-common": patch
---

Fix: `catalog.updateSystem` ignored `description: null` and `metadata: null`, so those fields could never be cleared although the contract says null clears. Null now clears (description to empty, metadata to `{}`) and an omitted field still leaves the value unchanged; `catalog.updateGroup` clears `metadata` the same way. New `resolvePatchField` helper in `@checkstack/backend-api` keeps the three states apart, and a repo-wide guard fails on a handler that collapses an input null into undefined. The delete docs now say deletes are idempotent (a success does not prove the system existed) and list what reacts to a deleted system.
