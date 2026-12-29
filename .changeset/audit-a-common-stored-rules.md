---
"@checkstack/common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-frontend": patch
---

A check rule saved by an older version no longer makes the health checks list fail to load.

- A stored rule with a very long expected value, a long JSONPath or an object as value runs as before. The editor and the API show a text over the limit cut, and more than 100 rules shortened, and say so. Saving a check without changing its rules keeps them in full. To change the rules of such a check item, correct or remove the marked rule first.
- A stored rule with a comparison that does not exist is shown in the editor and reports an error until you correct or remove it. It is no longer left out of the result.
- Only a rule that the stored check already has keeps the comparison from before 1.0. A new or copied rule uses the current one.
- Creating a check together with its system now checks the rules like every other save. An invalid rule was stored before and failed at run time.
