---
"@checkstack/healthcheck-execution": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/satellite": patch
---

A check that cannot run is always recorded as a failure of the right environment.

- A run that fails before it collects anything (a broken configuration, a refused connection, a timeout) is stored for its environment, counts for the status, opens the problem and starts "health check failed" automations. It no longer closes an open problem.
- A database problem while a finished check is saved never counts as a failure of its target. The result is saved again a moment later.
- The timeout of a run now also covers reading its secrets, so a secret store that does not answer fails the run instead of blocking it.
- A check whose collector plugin is not installed fails and names the collector. Before, it was reported healthy.
- A check that runs only on satellites becomes degraded while none of them is online. Before, it kept its last status.
- A result with characters the database cannot store is cleaned and saved. Before, the run was lost.
