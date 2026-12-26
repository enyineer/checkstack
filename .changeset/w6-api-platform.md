---
"@checkstack/auth-common": major
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/gitops-common": major
"@checkstack/gitops-backend": minor
"@checkstack/integration-common": major
"@checkstack/integration-backend": minor
"@checkstack/integration-frontend": minor
"@checkstack/secrets-common": major
"@checkstack/announcement-common": major
"@checkstack/announcement-backend": minor
"@checkstack/announcement-frontend": minor
"@checkstack/pluginmanager-common": major
"@checkstack/pluginmanager-frontend": minor
"@checkstack/cache-common": major
"@checkstack/queue-common": major
"@checkstack/automation-common": major
"@checkstack/ai-common": major
"@checkstack/ai-backend": minor
"@checkstack/notification-common": major
"@checkstack/notification-backend": minor
"@checkstack/script-packages-common": major
"@checkstack/api-docs-frontend": major
"@checkstack/backend": minor
"@checkstack/common": major
"@checkstack/gitops-frontend": minor
"@checkstack/notification-frontend": minor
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
- gitops: `listProvenance` is paginated (`limit` 1-100 default 20, `offset`) and returns `{ items, total, limit, offset }` instead of an array; it gained a `kind` filter, and its input is no longer optional. A new `listSyncedProvenance` (not AI-exposed) returns the synced entries for editor lock indicators, capped at 5000 with a `truncated` flag.
- gitops: provider and provenance string fields are bounded (target 500, path pattern 1000, base URL a URL up to 2000, token 4096, sync interval 60-86400 seconds).
- integration: `updateConnection` validates the merged config against the provider schema (BAD_REQUEST with per-field issues) and only maps a genuine missing connection to NOT_FOUND; other errors are no longer reported as NOT_FOUND.
- notification: `markAsRead` and `deleteNotification` take `id` instead of `notificationId`.
- common: shared `ResourceIdSchema` (`z.string().min(1).max(255)`); every id input in the platform contracts now uses it, so ids longer than 255 characters or empty are rejected.
