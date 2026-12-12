---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/ui": patch
---

One name per check type and schedule, a hint for systems without checks, and a run detail without repeats.

- New `checkTypeLabel` and `scheduleLabel` (healthcheck-common): a check is named after the type the user picked ("Website or API", "TypeScript script", "Shell script") in the editor title, the check list, its type filter and the system drawer (which showed the raw strategy id), and schedules read "Every minute" everywhere instead of "Every 60s".
- Systems list and configure mode: a system without a health check says "No health checks", with an "Add check" link (prefilled with the system) for callers who may add one, instead of a bare "No data".
- Run detail: the timing shows each phase once (bar and duration on one line, then the total) instead of bars followed by a table of the same numbers, and the value tiles that repeated every field below the result are gone.
- `ResultViewer` names each check item that failed (could not run, or returned its own failure) with its message (`itemErrors`), above the rules.
