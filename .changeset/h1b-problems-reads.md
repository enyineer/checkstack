---
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
---

Problems gain the reads the redesigned Home needs. `listProblems` takes `withoutSystem` (only problems not tied to a system) and `changedSince` (problems that opened, closed, escalated or started flapping at or after a time; pair it with `states` to include recoveries). The new `listRecurringProblems({ systemIds?, days, minOpens })` lists the problem keys that opened at least `minOpens` times in the last 1 to 30 days, grouped in one read-filtered query, most opens first, at most 10, each linking to its most recent problem. A new migration adds `problems_opened_at_idx` and `problem_events_at_idx` so both reads are index-served.
