---
"@checkstack/slo-backend": minor
---

Fix: the SLO embed widgets read with the service client, so a viewer also saw objectives Checkstack's own UI hides from them; they read as the viewer now. Add the `slo.burn` entity-section widget: per objective, the burn rate (1 is exactly on budget pace), a trend from the last seven daily snapshots and a plain label.
