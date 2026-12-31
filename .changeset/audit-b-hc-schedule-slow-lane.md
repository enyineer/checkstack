---
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-browser-backend": patch
---

Browser checks and hanging checks take turns instead of being skipped.

- Before, a browser check or a check that kept timing out was skipped when too many others ran at the same moment. The same checks could lose on every tick and never run. Now they wait for their turn, also when a satellite runs the same check.
- Browser checks no longer compete with hanging checks of other types.
- A check that keeps timing out stays limited until it recovers. Before, the limit was lifted after every shortened run, so hanging checks could delay healthy ones.
- A strategy can declare `capabilities.maxConcurrent`, the number of heavy runs it can do at once.
