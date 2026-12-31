---
"@checkstack/slo-backend": minor
---

Migrate the `slo` entity (now a `defineEntityType`), the error-budget outcome and the achievement / weekly digest triggers to the typed automation registries (`defineTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.
