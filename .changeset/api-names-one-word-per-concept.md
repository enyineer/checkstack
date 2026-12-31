---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/frontend-api": major
"@checkstack/ai-backend-api": major
"@checkstack/ai-common": major
"@checkstack/auth-backend-api": major
"@checkstack/automation-backend-api": major
"@checkstack/automation-common": major
"@checkstack/catalog-common": major
"@checkstack/catalog-backend-api": major
"@checkstack/command-backend-api": major
"@checkstack/dashboards-backend-api": major
"@checkstack/dashboards-common": major
"@checkstack/embed-backend-api": major
"@checkstack/gitops-backend-api": major
"@checkstack/healthcheck-backend-api": major
"@checkstack/integration-backend-api": major
"@checkstack/notification-backend-api": major
"@checkstack/notification-common": major
"@checkstack/oncall-backend-api": major
"@checkstack/outbound-proxy-backend-api": major
"@checkstack/problems-backend-api": major
"@checkstack/satellite-backend-api": major
"@checkstack/secrets-backend-api": major
"@checkstack/status-page-backend-api": major
"@checkstack/storage-backend-api": major
"@checkstack/telemetry-backend-api": major
"@checkstack/tips-backend-api": major
"@checkstack/tips-common": major
"@checkstack/triage-backend-api": major
"@checkstack/triage-common": major
"@checkstack/voice-backend-api": major
"@checkstack/scripts": patch
---

Use one word per concept in every contract

A contribution has an `id`, a `label`, an optional `description`, an `icon` and an `order` (lowest first), whichever extension point it goes to. Voice providers and GitOps provider types are registry definitions now, so they can set `order`, `docsUrl` and `icon` like every other entry. The fields of the API and the stored values keep their names.

BREAKING CHANGES:

- The name of a contribution is `label`. It replaces `displayName` (voice providers and engines, mention providers), `name` (search providers, automation templates, AI skills, speech library entries), `title` (triage sources, storage namespaces, AI guidance, AI tools, embed and dashboard widgets) and `kindLabel` (secret references).
- The own id is `id`. It replaces `sourceId`, `scope`, `view`, `dimension`, `kind` (satellite capability), `name` (usage metric), `dataSourceId`, `widgetId` and `visualizationId`.
- A position is `order`, lowest first. It replaces `priority` of search providers and triage responders and `rank` of triage task kinds. Search providers sorted the highest first: turn your number around (the default is 100).
- "The strongest wins" is `precedence`: it replaces `priority` of text-to-speech and speech-to-text engines.
- `featured` of a check template is `featuredOrder`.
- An icon is `icon`, not `iconName`, for commands and alert types. An alert type has `label`, `description` and `icon` directly, not in `display`.
- A connection check is `testConnection`, not `test` or `testDraft`. The result of an action, a delivery and a parse says `ok`, not `success`. The default secrets backend says `isDefault`, not `default`.
- A dashboard data source has `query: Versioned`, a visualization has `options: Versioned` and a satellite capability has `payload: Versioned`. They replace the separate schema, version and migrations fields. The stored version numbers are the same.
- A satellite capability handler no longer receives `version`: the platform migrates the payload first.
- The argument of `register` is the definition. `aiToolExtensionPoint`, `aiScriptContextExtensionPoint` and `problemMuteSourceExtensionPoint` have no wrapper object, and `defineStorageAdapter` takes the adapter. `registerTemplates` is `register`.
- `storedConfig` of a GitOps provider type is `config`.
- `ai.title` and `ai.name` of a procedure are `ai.label` and `ai.id`.
- `order` is optional in the metadata of system tabs, overview cards, settings sections and signals tabs, and `readGate` is `gate`.
