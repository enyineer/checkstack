---
"@checkstack/healthcheck-backend": minor
---

Record a change log of health-check configurations and assignments (created, updated with a field-level diff, deleted, paused, resumed, assigned, unassigned) with the actor, from the API and from GitOps (only real changes). Diffs are built from redacted configurations and secret-looking keys are masked, so no secret value is stored. Rows are pruned after 90 days by the retention job (new migration: `health_check_config_changes`).

Contribute to the system hub: status and since, per-environment status, failing checks with locations and a one-line summary of the newest failing result, and activity from status transitions and the change log. `catalog.system.situation_changed` is broadcast next to `SYSTEM_STATUS_CHANGED` and whenever the per-check status vector changes.
