---
"@checkstack/ai-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/cache-backend": patch
"@checkstack/catalog-common": minor
"@checkstack/command-backend": patch
"@checkstack/command-frontend": patch
"@checkstack/common": minor
"@checkstack/dashboards-backend": patch
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": patch
"@checkstack/frontend": patch
"@checkstack/frontend-api": minor
"@checkstack/gitops-backend": patch
"@checkstack/gitops-common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-common": minor
"@checkstack/integration-backend": patch
"@checkstack/maintenance-common": minor
"@checkstack/navigation-common": minor
"@checkstack/navigation-frontend": patch
"@checkstack/notification-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/settings-frontend": patch
"@checkstack/status-page-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/tips-backend": patch
"@checkstack/tips-common": minor
"@checkstack/tips-frontend": patch
---

Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
