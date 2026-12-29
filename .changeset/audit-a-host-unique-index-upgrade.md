---
"@checkstack/backend": patch
---

Upgrading an installation whose incidents were changed after they were created no longer stops with a duplicate number. A unique index is now created after the migration that changes the rows it covers. An upgrade that already stopped there continues by itself on the next start.
