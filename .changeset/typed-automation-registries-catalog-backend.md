---
"@checkstack/catalog-backend": minor
---

Migrate the `catalog-system` and `catalog-group` entities (now `defineEntityType`), the system triggers and `update_metadata` to the typed automation registries (`defineAction` / `defineEntityTrigger`), removing every widening cast. The system payload mappers now read the validated entity state. Persisted ids and payloads are unchanged.
