---
"@checkstack/integration-webhook-backend": minor
---

Migrate the send action to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.
