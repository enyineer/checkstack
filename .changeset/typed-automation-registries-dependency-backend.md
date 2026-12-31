---
"@checkstack/dependency-backend": minor
---

Migrate the `dependency-edge` entity (now a `defineEntityType`), its triggers, `impact_propagated` and the dependency actions to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger`), removing every widening cast. Persisted ids and payloads are unchanged.
