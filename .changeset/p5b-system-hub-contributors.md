---
"@checkstack/maintenance-backend": minor
"@checkstack/dependency-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/anomaly-backend": minor
---

Contribute to the system hub: scheduled and running maintenance (with the `maintenance` status while running) and maintenance activity, broadcasting `catalog.system.situation_changed` with every `maintenance.updated`; downstream reach (systems that depend on this one, up to three hops, unreadable ones only counted); breaching and at-risk SLOs; and confirmed, unsuppressed anomalies.
