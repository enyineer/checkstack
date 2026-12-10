---
"@checkstack/notification-backend": minor
---

Migrate the delivered / failed triggers and the send action to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.
