---
"@checkstack/healthcheck-backend": patch
---

The health widgets in Backstage and other embeds show the same status as the Systems list. An open incident, a missed SLO or a running maintenance now counts, so a system with passing checks and an open critical incident reads "Down" with the reason, not "Up". Fleet health now counts systems in maintenance.
