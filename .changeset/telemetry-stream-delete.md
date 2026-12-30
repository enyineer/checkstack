---
"@checkstack/backend-api": minor
"@checkstack/logstream-backend": patch
---

Deleting a log stream removes everything it owns, also the pattern variable
numbers and data that another pod was still writing. Data left behind by earlier
deletions is removed automatically. `backend-api` adds `lockParentRow`,
`writeWhileParentExists` and `findOrphanedParentIds`.
