---
"@checkstack/integration-teams-backend": minor
---

Migrate the post-message action to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.
