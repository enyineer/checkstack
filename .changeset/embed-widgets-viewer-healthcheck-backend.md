---
"@checkstack/healthcheck-backend": minor
---

Fix: the health embed widgets read with the service client, so a viewer also saw health checks and run history Checkstack's own UI hides from them; they read as the viewer now. Add the `healthcheck.checkHistory` entity-section widget (each check's recent runs, oldest first, at most 30 runs and 20 checks, one history read per system), and make the fleet health and systems overview widgets read the request's environment slice.
