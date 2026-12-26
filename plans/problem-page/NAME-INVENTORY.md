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
| AiTool.title / AiToolDescriptor.title / `ai.title` on every contract procedure (AiExposedToolBase) | core/ai-common/src/tool.ts, core/common/src/types.ts | `title?` -> `title`; `humanizeToolName` and the chat `KNOWN_LABELS` / `ACTION_VERBS` id-to-label tables deleted | 671 tools titled (638 projected from contracts, 33 hand-authored) |
| defineSettings `ai: { get, update }` | core/common/src/define-settings.ts | `string` -> `{ title, description }` | the 10 settings definitions that emit tools |

## Plugin titles

`definePluginMetadata({ pluginId, title })`: `title` is declared in every shipped `plugin-metadata.ts` (64 files added in this sweep). The interface field `PluginMetadata.title` (core/common/src/plugin-metadata.ts) is now REQUIRED in the type. Tests and harnesses build metadata with `testPluginMetadata({ pluginId })` (fills a title; from `@checkstack/common`), the host uses `corePluginMetadata`, and code that only needs the id (service-registry factories, the trigger registry, dynamic ids in the plugin loader) takes `PluginIdentity` (`pluginId` and `previousPluginIds`). About 700 call sites were converted by codemod. `scripts/display-name-required.test.ts` still asserts that every shipped `plugin-metadata.ts` declares a real title. The scaffolder templates declare it.

## Also made required in the follow-up

- `AccessRule.resourceLabel` and the `label` of `defineAccessRule` (53 resource groups got a label); `resourceLabelPlural` stays optional because it defaults from the required label.
- The hooks wire schema carries `resourceLabel` as required.
- Automation trigger and action `category` (the picker group heading; the `"Uncategorized"` fallback is gone from the registries).
- Collector `instanceNoun` (`{ singular, plural }`), for the problem headline ("4 of 5 requests").

## Already required (checked, no change needed)

All registries extending `RegistryDefinition` (`label: Text`, core/common/src/registry-definition.ts): health-check strategies and collectors, auth strategies, notification strategies' `displayName`, integration providers, secrets backends, storage adapters, cache and queue backends, dashboard and status-page widget types, embed widget types, telemetry source types, automation actions, triggers and artifact types, flow node types, speech engines and voice providers, resource kinds, problem kinds, satellite capability descriptions.

## Deliberate exceptions (documented, not optional names for definitions)

- `NotificationStrategy` `displayName?` on per-user contact fields: these are people's display names, not definitions.
- `NotificationMessageFormat`: a format key, not a registered definition.
- `resourceLabelPlural?` on access rules: derived from the required `resourceLabel` (label plus "s") when absent; set only for an irregular plural.
- Automation outcome `noun?`: re-checked, stays optional. It is sentence wording ("incident" in "when an incident opens"), defaults to the real word "system" and is never shown in place of an id. Plugin-contributed target dimensions are named by their provider's required `label` in every message and summary (`dimensionNoun` in `core/automation-backend/src/outcomes/target-resolver.ts`); a dimension no installed plugin provides reads "unknown target type", never its id.
- `SystemTabSectionMetadata.title?`: re-checked, stays optional. It is an optional heading above a section body, not the name of an id: a section without one renders with no heading and no `aria-label`, and nothing falls back to the section's extension id.
- The synthetic `AccessRule` that `procedure-gate` builds for a bare `{ resource }` gate carries `resourceLabel: resource`; it is never rendered (it only feeds the gate check).
- `ProblemSummary.headline` and `ProblemSummary.trend` are optional-nullable on the wire: older payloads and kinds that send no story have none.
- `EnvelopeCollectorInfo.instanceNoun?`: absent only for a stored entry whose collector is no longer installed (no definition to ask); counts then say "items". The definition field itself (`CollectorStrategy.instanceNoun`) is required.
- Stored wire data from older versions keeps its optional fields: the gitops evidence `typeLabel` (every writer now sets it; the schema stays optional so old rows parse) and the automation schema `category` default.
- `SatelliteStrategyReadiness.label` (wire schema, satellite-common/src/schemas.ts:21): optional on the wire only because stored rows from older agents lack it; the UI says "Unknown check type" and never the id.
- `SystemHubContributor.sourceId`: the sourceId is surfaced in coverage; the contributor's `title` carries the name.

## Guards

- `scripts/problem-stories-render.test.tsx`: every in-tree kind's real story builder renders on the problem page and `assertNoDefinitionIdLeak` passes (text nodes are joined, so an id glued to the next element is still caught; proven by a temporary leaking label).
- `scripts/story-link-namespaces.test.ts`: one resolver per story-link namespace.
- `checkstack/no-raw-id-display` also runs on `*.logic.ts` with `definitionOnly` (plugin-defined ids only).
- `scripts/display-name-required.test.ts`: every plugin-metadata declares a title, and every registration captured by the recording harness has a non-empty name that is not its id (fails when blanked, proven on `healthcheck-smtp` and on a missing plugin title).
- `scripts/eslint-rules/no-raw-id-display.mjs` (`definitionIdLabel`, `splitDefinitionId`, `idFallback`).
- `core/test-utils-frontend`: `assertNoDefinitionIdLeak` (inside `renderProblemEvidence`) and the Playwright scanner's `<pluginId>.<slug>` pattern (`definitionIdPattern`).
- `scripts/check-ai-surface.ts` (`checkToolTitles`) and `scripts/display-name-required.test.ts`: every registered AI tool, hand-authored and projected, has a non-empty title that is not its id or the id read as words, reads as prose, and is unique (the real tool set is enumerated with `buildRealToolSet`).
- `core/ai-frontend/src/lib/tool-title.test.ts`: the chat labels a tool with its title, an unknown tool as "Unknown tool" (never the id).
- `core/scripts/src/templates-names.test.ts`: scaffolded plugins ship with names.

## Grouping

- Automation triggers, actions and templates are grouped by the plugin-declared `category` heading (now required, so every item has a group). A category is the owning domain's own word ("Incidents", "Jira", "On-call"), which is also what the owner plugin is called for people; using it instead of the raw plugin title lets one plugin (for example the incident plugin with "Incidents" and "Status") split a long list sensibly.
- Team grants (resource kinds in the create-grants and resource-grants editors) are grouped under the owning plugin's display name (`useKindGroups`, namespace `plugin`).
- Problem story findings group by symptom; links group by role (primary, subject, related).
