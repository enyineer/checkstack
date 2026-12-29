---
"@checkstack/healthcheck-backend": patch
---

The health widgets in Backstage and other embeds show the same status as the Systems list. An open incident, a missed SLO or a running maintenance now counts, so a system with passing checks and an open critical incident reads "Down" with the reason, not "Up". A system that is down only through another one says "Affected by another system". When a source of issues cannot be read, the widget reports an error instead of showing systems as up. Fleet health now counts systems in maintenance.
