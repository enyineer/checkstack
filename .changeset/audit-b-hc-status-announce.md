---
"@checkstack/automation-backend-api": minor
"@checkstack/automation-backend": minor
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-backend": patch
---

A change of a system's health always reaches automations, SLOs and dependencies.

- A system with environments now sends a change event when its overall status changes. Before, only its environments did.
- Pausing or unassigning the only failing check tells that the system is no longer down, so an outage does not keep counting.
- The trigger "System health degraded" fires only when a system becomes degraded or goes down, also at its first result or after a break in monitoring. Pausing or removing the checks of a healthy system does not fire it. "System health restored" also fires when a system that was not checked is up.
- A change event that could not be sent is sent again instead of being lost, also after a check was paused or unassigned, or when the environments of a system changed. The same goes for the status history and the problem: one failed step no longer stops the others.
- An entity write can bring the previous state it compares with (`previous` in `mutate`), for a kind whose tables already hold the new state.
