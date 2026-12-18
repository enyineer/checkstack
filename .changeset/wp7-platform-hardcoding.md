---
"@checkstack/satellite-backend": major
"@checkstack/satellite-common": minor
"@checkstack/satellite-frontend": major
"@checkstack/logstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/telemetry-backend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-backend-api": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
"@checkstack/incident-backend": minor
"@checkstack/status-page-common": minor
"@checkstack/status-page-frontend": major
"@checkstack/frontend": minor
---

The platform frontends stop naming the plugins that contribute to them.

BREAKING CHANGES:
- `@checkstack/satellite-frontend`: `KNOWN_SATELLITE_CAPABILITIES` is removed and `toCapabilityBadges` takes `{ capabilities, described }`. Labels and explainers of advertised agent capabilities now come from the handlers that serve them.
- `@checkstack/satellite-backend`: `SatelliteCapabilityRouter` gains `listAdvertisedCapabilities()`.
- `@checkstack/status-page-frontend`: `PublicIncidentDetailView` and `PublicMaintenanceDetailView` are no longer exported; use `PublicEventDetailHost` (`kind` + `id`).

Additive: `SatelliteCapabilityHandler.advertises` and the `satellite.listCapabilityDescriptions` procedure; the outcome `noun` (`defineOutcome`, `TriggerOutcomeInfo.noun`) replaces the editor's `entityKind.includes("incident")` branch (the incident outcomes declare `noun: "incident"`); `PublicEventDetailSlot` lets a plugin contribute a public detail page for its own item kind. api-snapshots (automation, satellite) were regenerated (additive).
