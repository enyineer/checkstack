---
"@checkstack/oncall-backend": minor
---

External schedule providers: a schedule's provider now receives the resolved config of the integration connection it points at (secrets resolved by the secrets platform, never logged), and a missing or foreign connection is a clear error. People of an external schedule become Checkstack users by a manual mapping (new table `external_user_mappings`, migration 0001, cleared when a user is deleted), else by verified email; the mapping is applied after the shared-cache read so an edit takes effect on the next read. New procedures `listScheduleProviders`, `listProviderConnections`, `listProviderSchedules`, `listExternalPeople` and `setExternalUserMapping`. Depends on `@checkstack/integration-backend`.
