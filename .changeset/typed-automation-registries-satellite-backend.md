---
"@checkstack/satellite-backend": minor
---

Migrate the `satellite-connection` entity (now a `defineEntityType`) and its connection triggers to the typed automation registries (`defineEntityTrigger`), so the triggers read the validated connection state. Persisted ids and payloads are unchanged.
