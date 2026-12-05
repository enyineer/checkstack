---
"@checkstack/backend-api": minor
---

Add the `listKey` pre-handler hook `context.listAccess[listKey].filterReadableIds({ ids })` and the `fillReadablePage` helper. The hook runs the exact per-id read decision the `listKey` post-filter makes (the post-filter now calls the same internal helper, so enforcement is unchanged and still runs on the final output). `fillReadablePage` pages an ordered source until `limit` readable rows are collected, with a scan cap, so a limited list no longer returns fewer rows to team-scoped callers.
