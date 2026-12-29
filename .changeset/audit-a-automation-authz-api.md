---
"@checkstack/automation-backend-api": minor
"@checkstack/slo-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/satellite-backend": patch
---

Plugins can check what an automation's service account may do.

- Steps get `runAsAccess`. `runAsProblems` and `refusedBy` check it before a step changes something; `fakeRunAsAccess` (from `@checkstack/automation-backend-api/testing`) stands in for it in tests.
- A trigger can declare `requiredAccessRules` and `reads`, and an entity type can declare `readRequires`: what a service account needs to receive an event or to read the state. The service level objective, anomaly and satellite entities declare it.
