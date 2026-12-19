---
"@checkstack/announcement-frontend": major
"@checkstack/anomaly-frontend": major
"@checkstack/auth-common": major
"@checkstack/auth-frontend": major
"@checkstack/automation-common": major
"@checkstack/automation-frontend": major
"@checkstack/catalog-common": major
"@checkstack/catalog-frontend": major
"@checkstack/dashboards-common": major
"@checkstack/dashboards-frontend": major
"@checkstack/dependency-frontend": major
"@checkstack/gitops-frontend": major
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-frontend": major
"@checkstack/incident-frontend": major
"@checkstack/integration-webhook-frontend": major
"@checkstack/logstream-frontend": major
"@checkstack/maintenance-frontend": major
"@checkstack/metricstream-frontend": major
"@checkstack/notification-common": major
"@checkstack/notification-frontend": major
"@checkstack/oncall-frontend": major
"@checkstack/problems-common": major
"@checkstack/queue-frontend": major
"@checkstack/satellite-frontend": major
"@checkstack/script-packages-frontend": major
"@checkstack/slo-frontend": major
"@checkstack/status-page-common": major
"@checkstack/status-page-frontend": major
"@checkstack/telemetry-common": major
"@checkstack/telemetry-frontend": major
"@checkstack/tips-common": major
"@checkstack/tracestream-frontend": major
"@checkstack/triage-common": major
"@checkstack/ui": major
"@checkstack/voice-common": major
"@checkstack/voice-frontend": major
---

Slot contracts are frozen for 1.0: slots live in the owning `*-common` package, ordering has one vocabulary, authoring helpers mint ids one way, and options resolvers return pages.

BREAKING CHANGES:

- `HealthCheckDiagramSlot`, `HealthCheckDiagramSlotContext`, `TypedAggregatedBucket`, `createDiagramExtensionFactory` and `diagramMatchesStrategy` moved from `@checkstack/healthcheck-frontend` to `@checkstack/healthcheck-common` (no re-export).
- `SubjectKindSlot`, `SubjectKindMetadata`, `SubjectKindRenderer`, `FollowDetailsSlot`, `followDetails`, `FollowDetailsMetadata` and `FollowDetailsComponent` moved from `@checkstack/notification-frontend` to `@checkstack/notification-common`. `SubjectKindRenderer.label` is `Text`, its `icon` is a component taking `className`.
- `TeamDetailSectionsSlot`, `TeamDetailSectionContext`, `SignInMethodSlot` and `SignInMethodContext` moved from `@checkstack/auth-frontend` to `@checkstack/auth-common`.
- Ordering: `priority` is `order` (lower first) in every slot metadata type (`SlotOrdering`); `rank` is `precedence` (higher wins) in `ResultViewerSlot` metadata; `SystemActionMetadata.priority` is split into `order` (menu position) and `precedence` (primary candidate, higher wins). Every metadata type now extends `SlotOrdering`.
- `defineStatusWidgetRenderer`, `defineStatusWidgetEditorPart`, `defineDashboardDataSource`, `defineDashboardVisualization`, `defineProblemEvidenceRenderer` and `defineFlowNodeEditor` take `scope: extensionScope(pluginMetadata)` (a local id; the scope prefixes it with the plugin id) instead of `pluginMetadata` / a full id / positional arguments. `defineProblemEvidenceRenderer({ scope, kind, component })` mints `<pluginId>.problem-evidence.<kindId>` (it was `problems.evidence.<kindId>`).
- `StatusWidgetManageLink.label` and `DashboardVisualizationMetadata.newPanelTitle` are `Text`.
- Options resolvers return `OptionsPage` (`{ items, nextCursor?, truncated? }`) and receive `query`, `cursor`, `limit` and `signal`; the `@checkstack/ui` `OptionsResolver` takes an optional request and may return an array or a page. Pickers search on the server for a partial list and offer "Load more".
