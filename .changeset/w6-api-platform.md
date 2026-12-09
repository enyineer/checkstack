---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/integration-common": minor
"@checkstack/integration-backend": minor
"@checkstack/integration-frontend": minor
"@checkstack/secrets-common": minor
"@checkstack/announcement-common": minor
"@checkstack/announcement-backend": minor
"@checkstack/announcement-frontend": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/cache-common": minor
"@checkstack/queue-common": minor
"@checkstack/automation-common": minor
"@checkstack/ai-common": minor
"@checkstack/ai-backend": minor
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/script-packages-common": minor
"@checkstack/api-docs-frontend": minor
"@checkstack/backend": minor
---

1.0.0 API sweep of the platform packages (auth, secrets, gitops, integration, notification, automation, ai, announcement, queue, cache, script-packages, plugin manager, api-docs).

Every caller in the repo (frontends, backends, SDK, screenshots, docs, AI guidance) is updated. Public inputs gained `.max` bounds, `.int().min()` counts and `.describe()` text; `meta.ai` is unchanged except where noted.

BREAKING CHANGES:
- auth: `accessRules` is renamed `getMyAccessRules` (REST path `/api/auth/getMyAccessRules`).
- auth: `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
- auth: `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`.
- auth: stricter input bounds (ids max 200, names max 100, descriptions max 500, passwords max 1024, relation and access-rule arrays capped).
- gitops: removed the deprecated secret proxies `listSecrets`, `createSecret`, `rotateSecret`, `deleteSecret`, `getSecretUsage` and the `gitopsAccess.secret` access rules; use `secrets.*`. Rotating or changing a secret still re-syncs referencing entities through `secretsChangedHook`.
- gitops-common: removed the `secret-field` compat re-exports; import them from `@checkstack/secrets-common`.
- integration: `getConnection`, `deleteConnection`, `testConnection` take `{ id }` and `updateConnection` takes `id` instead of `connectionId`.
- integration: provider info no longer carries `supportedEvents` / `configSchema`; removed the unused webhook subscription, delivery log, event info schemas, signals and status-kind exports from `@checkstack/integration-common`.
- announcement: `dismissAnnouncement` takes `{ id }` instead of `{ announcementId }`; stricter title (200) and message (5000) limits.
- pluginmanager: `events` is renamed `listEvents`.
- notification: removed the unused service procedures `createGroup`, `deleteGroup`, `getGroupSubscribers`, `bulkSubscribe` and the unused schemas for external payloads, preferences and transactional results.
- ai: `listConversations` takes an optional `{ limit }` (default and max 100/200) and is now bounded.
- cache: `listEntries` default limit 50 (max 200); queue: `listJobs` default limit 50.
- api-docs-frontend: removed the deprecated `apiDocsRoutes` re-export; import it from `@checkstack/api-docs-common`.
