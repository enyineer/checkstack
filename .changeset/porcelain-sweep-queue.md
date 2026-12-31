---
"@checkstack/queue-frontend": patch
---

Porcelain sweep: the queue KPI tiles are flat cards with a `KpiValue` and a `StatusBadge` driven by the common `jobStateToKind` mapper (completed up, failed down, pending and processing neutral - pending is no longer amber). Job mobile cards are flat (failed jobs keep a down border instead of an accent stripe), job states are neutral words and the retried-attempts hint uses the degraded text token. `countToneStyles` is removed.
