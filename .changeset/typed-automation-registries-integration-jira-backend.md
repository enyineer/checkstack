---
"@checkstack/integration-jira-backend": minor
---

Migrate the Jira actions and issue lifecycle triggers to the typed automation registries (`defineAction` / `defineTrigger` / `defineEntityTrigger` / `defineOutcome`), removing every widening cast. Persisted ids and payloads are unchanged.

The upstream `jira.issue` artifact is now read with `readConsumedArtifact` (validated against its schema). `jira.add_comment` no longer returns an undeclared artifact (the engine already discarded it); the comment id stays in `externalId`.
