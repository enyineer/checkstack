---
"@checkstack/automation-backend-api": minor
"@checkstack/slo-common": minor
"@checkstack/problems-backend-api": minor
"@checkstack/problems-backend": minor
"@checkstack/satellite-backend": patch
---

Plugins can check what an automation's service account may do.

- Steps get `runAsAccess`. `runAsProblems` and `refusedBy` check it before a step changes something; `fakeRunAsAccess` (from `@checkstack/automation-backend-api/testing`) stands in for it in tests.
- A trigger can declare `requiredAccessRules` and `reads`, and an entity type can declare `readRequires`: what a service account needs to receive an event or to read the state. The service level objective, anomaly and satellite entities declare it.
- A trigger can declare `visiblePayload` to leave out what the account may not see, also on `defineNumericStateTrigger`.
- A requirement can set `globalRule` when a team role does not count.
- `problemGateReaderRef` tells who may read a problem: the read gate of its kind and the object the gate checks.
- The entries of the weekly digest event carry `systemId` and `objectiveId`.
