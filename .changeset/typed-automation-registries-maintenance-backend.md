---
"@checkstack/maintenance-backend": minor
---

Migrate the `maintenance` entity (now a `defineEntityType`), its triggers, actions and outcomes to the typed automation registries (`defineAction` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.
