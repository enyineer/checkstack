# Required display names: inventory

Rule R6: every plugin-defined id carries a REQUIRED human name in its interface; there is no fallback to the id. This file lists each interface that changed (before -> after), then the ones that already required a name and the deliberate exceptions.

## Changed in this sweep

| Interface | file:line | Before -> after | In-tree callers fixed |
| --- | --- | --- | --- |
| FilterDefinition.label | core/automation-backend-api/src/extension-points.ts:99 | `label?` -> `label` | see commits 744ee7ca9, 04f2de990 |
| PluginReadinessCheck.label | core/backend-api/src/plugin-system.ts:235 | `label?` -> `label` | see commits 744ee7ca9, 04f2de990 |
| ReadinessCheck.label | core/backend-api/src/readiness-registry.ts:24 | `label?` -> `label` | see commits 744ee7ca9, 04f2de990 |
| PublicHostResolver.label | core/backend-api/src/public-host.ts:54 | new required field | see commits 744ee7ca9, 04f2de990 |
| EntityLinkProvider.label | core/embed-backend-api/src/entity-links.ts:100 | new required field | see commits 744ee7ca9, 04f2de990 |
| PinnedArtifactProvider.label | core/outbound-proxy-backend-api/src/artifacts.ts:16 | new required field | see commits 744ee7ca9, 04f2de990 |
| EntityKindDefinitionBase.label (git-ops kind) | core/gitops-backend-api/src/kind.ts:100 | `label?` -> `label` | see commits 744ee7ca9, 04f2de990 |
| NotificationAcknowledgeAction.label | core/notification-backend-api/src/acknowledge.ts:27 | `label?` -> `label` | see commits 744ee7ca9, 04f2de990 |
| ProblemMuteSource.noun | core/problems-backend-api/src/extension-points.ts:213 | `noun?` -> `noun` | see commits 744ee7ca9, 04f2de990 |
| StorageNamespaceDefinition.title | core/storage-backend-api/src/service.ts:22 | `title?` -> `title` | see commits 744ee7ca9, 04f2de990 |
| TriageIssueSource.title | core/triage-backend-api/src/extension-points.ts:45 | `title?` -> `title` | see commits 744ee7ca9, 04f2de990 |
| TriageTimelineProvider.title | core/triage-backend-api/src/extension-points.ts:360 | new required field | see commits 744ee7ca9, 04f2de990 |
| TriageTaskSource.title | core/triage-backend-api/src/extension-points.ts:429 | `title?` -> `title` | see commits 744ee7ca9, 04f2de990 |
| createLinkedStreamTriageSource({ title }) | core/triage-backend-api/src/linked-streams.ts:97 | `title?` -> `title` | see commits 744ee7ca9, 04f2de990 |
| CallConversationEngine.displayName | core/voice-backend-api/src/index.ts:455 | `displayName?` -> `displayName` | see commits 744ee7ca9, 04f2de990 |
| DashboardSectionMetadata.title | core/frontend-api/src/slots.ts:209 | `title?` -> `title` | see commits 744ee7ca9, 04f2de990 |
| HomeSectionMetadata.title | core/frontend-api/src/slots.ts:231 | `title?` -> `title` | see commits 744ee7ca9, 04f2de990 |

## Plugin titles

`definePluginMetadata({ pluginId, title })`: `title` is declared in every shipped `plugin-metadata.ts` (64 files added in this sweep). The interface field `PluginMetadata.title` (core/common/src/plugin-metadata.ts:48) stays optional in the TYPE because the host and about 700 test fixtures construct bare `{ pluginId }`; it is REQUIRED for every shipped plugin and enforced by `scripts/display-name-required.test.ts` (fails on a missing title). The scaffolder templates declare it.

## Already required (checked, no change needed)

All registries extending `RegistryDefinition` (`label: Text`, core/common/src/registry-definition.ts): health-check strategies and collectors, auth strategies, notification strategies' `displayName`, integration providers, secrets backends, storage adapters, cache and queue backends, dashboard and status-page widget types, embed widget types, telemetry source types, automation actions, triggers and artifact types, flow node types, speech engines and voice providers, resource kinds, problem kinds, satellite capability descriptions.

## Deliberate exceptions (documented, not optional names for definitions)

- `NotificationStrategy` `displayName?` on per-user contact fields: these are people's display names, not definitions.
- `NotificationMessageFormat`: a format key, not a registered definition.
- `defineAccessRule` `resourceLabel?`: only meaningful for team-scopable resources; the access-rule description is the required name and is what the `accessRule` namespace resolves.
- `SatelliteStrategyReadiness.label` (wire schema, satellite-common/src/schemas.ts:21): optional on the wire only because stored rows from older agents lack it; the UI says "Unknown check type" and never the id.
- `SystemHubContributor.sourceId`: the sourceId is surfaced in coverage; the contributor's `title` carries the name.

## Guards

- `scripts/display-name-required.test.ts`: every plugin-metadata declares a title, and every registration captured by the recording harness has a non-empty name that is not its id (fails when blanked, proven on `healthcheck-smtp` and on a missing plugin title).
- `scripts/eslint-rules/no-raw-id-display.mjs` (`definitionIdLabel`, `splitDefinitionId`, `idFallback`).
- `core/test-utils-frontend`: `assertNoDefinitionIdLeak` (inside `renderProblemEvidence`) and the Playwright scanner's `<pluginId>.<slug>` pattern (`definitionIdPattern`).
- `core/scripts/src/templates-names.test.ts`: scaffolded plugins ship with names.
