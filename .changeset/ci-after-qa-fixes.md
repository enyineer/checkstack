---
"@checkstack/automation-backend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/frontend-api": patch
"@checkstack/incident-frontend": patch
---

Fix three small product bugs found while updating the browser tests to the new wording.

- Automation explanations format the "current time" instant explicitly (month, day, year, time, UTC), so the text no longer changes with the ICU version of the runtime.
- The Secrets page and the Teams tab show their "Add secret" and "New team" button once, instead of twice while the list is empty. The secret detail page no longer says "Unknown storage backend" while the storage settings load.
- The incidents list keeps its table and filters on screen while "Show resolved" or a status filter loads, instead of swapping the whole page for a spinner. `useAllPagesQuery` gains an optional `keepPrevious` flag for this.
