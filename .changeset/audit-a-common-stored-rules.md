---
"@checkstack/common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
---

A check rule saved by an older version no longer makes the health checks list fail to load.

- A stored rule with a very long expected value, a long JSONPath or an object as value loads and runs as before. The length limits apply to new rules when you save them.
- A stored rule with a comparison that does not exist is shown in the editor and reports an error until you correct or remove it. It is no longer left out of the result.
- Only a rule that the stored check already has keeps the comparison from before 1.0. A new or copied rule uses the current one.
- Creating a check together with its system now checks the rules like every other save. An invalid rule was stored before and failed at run time.
