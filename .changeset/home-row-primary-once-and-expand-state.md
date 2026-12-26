---
"@checkstack/triage-frontend": patch
---

Fix two bugs in Home's "Needs attention" rows. On a phone an expanded row showed its primary action ("Open system") twice, once in the row and once in the details bar; the details bar no longer carries it, so the action appears exactly once in every layout and state. And a row the user opened or closed could snap back (a closed row re-opened, so it "could not be closed") whenever a failed refetch or an access reload swapped the queue for its error or loading frame, because the expanded-row state lived inside the queue; the page now owns it (`useExpandedRows`), so a user's toggle always wins over auto-expand and survives refetches and remounts. The unused `primaryAction` helper is removed.
