---
"@checkstack/storage-common": major
"@checkstack/storage-backend-api": major
"@checkstack/storage-backend": patch
"@checkstack/storage-frontend": patch
---

Moving files to another storage skips files the old storage no longer has and
lists them, instead of stopping. The clean-up no longer deletes a file that was
stored again or reused recently, and file listings no longer repeat or skip
entries.

BREAKING CHANGES:
- `MoveState` has the new required fields `missing` and `missingObjects`. Set them in code that builds a `MoveState`.
- `StoredObject` has the new required field `lastUsedAt`. Set it in code that builds a `StoredObject`.
