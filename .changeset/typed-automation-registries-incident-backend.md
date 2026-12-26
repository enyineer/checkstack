---
"@checkstack/incident-backend": minor
---

Migrate the `incident` entity (now a `defineEntityType`), its triggers, actions and outcomes to the typed automation registries (`defineAction` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.

The upstream `incident` artifact is now read with `readConsumedArtifact` (validated against its schema). `resolve`, `add_update` and `update_status` no longer return an undeclared artifact (the engine already discarded it); the incident or update id stays in `externalId`.
