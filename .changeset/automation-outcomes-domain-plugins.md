---
"@checkstack/healthcheck-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/anomaly-backend": minor
---

Contribute automation outcomes (purpose-specific triggers and conditions over a target of systems) from the owning plugins:

- healthcheck: `system_becomes_unhealthy` (param `includeDegraded`), `system_becomes_degraded`, `system_recovers`, with the conditions "System is unhealthy / degraded / healthy". Environment targets match per-environment health slices.
- incident: `incident_opened` (event, param `minSeverity`), the condition-only `incident_open` ("System has an open incident", param `minSeverity`), `incident_resolved`.
- maintenance: `maintenance_starts` with the condition "System is in maintenance", `maintenance_ends`.
- slo: `error_budget_below` (param `percent`, 0-100) with the condition "Error budget is below X%". Every downtime write (open, close, upstream split, orphan close) now runs through the `slo` entity's `handle.mutate`, and the entity now reports a PUBLISHED budget (new `slo_budget_evaluations` table) so a crossing is a real change. A new `open-downtime-budget` job re-evaluates every objective with ongoing downtime every 5 minutes, so a crossing during a long outage fires within 5 minutes. Publishes are serialized per objective with an advisory lock, so concurrent evaluations emit one transition.
- anomaly: a new reactive `anomaly` entity over the `anomalies` table (system, environment, signal, state, active, severity); the detectors and suppression route their state-changing writes through it. New outcome `anomaly_detected` (param `minSeverity`) with the condition "System has an active anomaly".
