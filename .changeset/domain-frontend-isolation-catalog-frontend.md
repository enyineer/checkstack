---
"@checkstack/catalog-frontend": major
---

A domain frontend must not depend on another domain frontend. The pieces other plugins used moved to a shared home, and the stream "Linked systems" picker is now contributed through telemetry's `StreamSystemLinksSlot` instead of being imported by the stream plugins.

BREAKING CHANGES:
- Removed `useCatalogEntryActions`, `catalogManageHref`, `resolveCatalogEntryActions`, `CatalogEntryActions` and `CatalogManageIntent`. Import them from `@checkstack/catalog-common`.
- Removed `toPreviewOptions`, `environmentToPreviewFields`, `findSelectedEnvironment` and `EnvironmentPreviewOption`. Import them from `@checkstack/catalog-common`.
- Removed `LinkedStreamsCard`, `LinkedStreamItem`, `LinkedStreamsCardProps` and `useStreamEnvironmentColumn` (now in `@checkstack/telemetry-frontend`; the column takes an `environments` list).
- Removed `StreamSystemLinksSettingsCard`, `StreamSystemLinksEditor`, `StreamEnvironmentField` and their prop types. Render `StreamSystemLinksSlot` from `@checkstack/telemetry-common`; this package fills it.
