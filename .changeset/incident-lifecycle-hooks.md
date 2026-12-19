---
"@checkstack/incident-common": major
"@checkstack/incident-backend": major
"@checkstack/slo-backend": major
---

Incidents announce their lifecycle on four public, typed hooks and on the generic `core.resource.*` hooks, from every write path.

BREAKING CHANGES:

- `incident.lifecycle.changed` is removed, with `incidentLifecycleChangedHook`, `incidentLifecycleChangedPayloadSchema`, `IncidentLifecycleActionEnum`, `IncidentLifecycleAction` and `IncidentLifecycleChangedPayload` from `@checkstack/incident-common`, and `incidentHooks.lifecycleChanged` from `@checkstack/incident-backend`. Subscribe to `incidentHooks` from `@checkstack/incident-common` instead: `incident.incident.created`, `incident.incident.updated`, `incident.incident.resolved` and `incident.incident.deleted` (all `version: 1`). The payload is `{ incidentId, systemIds, status, severity }`, plus `changedFields?` on `updated`; never a record body. A health override added, changed or cleared is an `updated`; a transition to `resolved` is `resolved` (and not also `updated`). A subscriber of the old hook now subscribes to all four it needs, one worker group per hook (a worker group is unique within a plugin).
- `incidentHooks` is no longer exported from `@checkstack/incident-backend`; it lives in `@checkstack/incident-common`. `@checkstack/slo-backend` no longer exports `sloHooks` (see the SLO hooks changeset).
- Deliveries queued under `incident.lifecycle.changed` at upgrade time are not drained. The SLO downtime reconcile and the problem mute check are idempotent and self-heal on the next incident event.

Added:

- Every incident write announces `core.resource.created|updated|deleted` for `incident.incident` (ids and `changedFields` only) alongside the domain hook: the create, update, resolve, bulk resolve, delete and bulk delete RPCs, timeline update add, edit and delete, link add, update and remove, linking problems, problem events on the timeline, the `incident.create` (including the auto-incident dedupe path), `incident.resolve`, `incident.add_update` and `incident.update_status` automation actions, and a catalog system deletion that detaches a system. Nothing is announced for a failed write, a no-op update or a delete of a missing id.
- `@checkstack/slo-backend` and `@checkstack/oncall-backend` subscribe to the new hooks (SLO reconciles incident-forced downtime on all four; on-call resolves pages on `resolved` and `deleted`).
- The `incident` automation triggers (`incident.created`, `incident.updated`, `incident.resolved`) stay entity-derived; no duplicate triggers are registered from the hooks.
