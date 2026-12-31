---
"@checkstack/integration-script-backend": minor
---

Migrate the shell and script run actions to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.
