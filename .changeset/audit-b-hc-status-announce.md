---
"@checkstack/automation-backend-api": minor
"@checkstack/automation-backend": minor
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-backend": patch
---

A change of a system's health always reaches automations, SLOs and dependencies.

- A system with environments now sends a change event when its overall status changes. Before, only its environments did.
- Pausing or unassigning the only failing check tells that the system is no longer down, so an outage does not keep counting.
- A change event that could not be sent is sent again instead of being lost, also after a check was paused or unassigned, or when the environments of a system changed. The same goes for the status history and the problem: one failed step no longer stops the others.
- An entity write can bring the previous state it compares with (`previous` in `mutate`), for a kind whose tables already hold the new state.
