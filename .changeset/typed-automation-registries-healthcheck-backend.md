---
"@checkstack/healthcheck-backend": minor
---

Migrate the `health` entity (now a `defineEntityType`), its triggers, `check_failed`, its actions and the health outcomes to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.

The health transition triggers now declare `SystemHealthStatusSchema` (adding `unknown`) for `previousStatus` / `newStatus`, matching the entity state they are derived from, so a transition into or out of `unknown` is no longer dropped by the new payload validation.
