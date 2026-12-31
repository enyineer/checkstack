---
title: "How to contribute X"
description: "A task-oriented index of everything a plugin can contribute: the extension point or slot, the package to import from and the guide that explains it."
sidebar:
  order: 1
---

Pick the thing you want to add, find its row, and follow the guide. Each row names the extension point or slot id (the pages of the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) hold the full interface, the owning file and a usage example), the package you import it from, and the guide that explains it in depth. This page is an index, not a second copy of the guides.

If you have not written a plugin yet, start with [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/).

## How contributing works

Backend extension points are filled from `init` of a backend plugin. `register(env)` only declares, and `env.getExtensionPoint` throws there. The handle is bound to your plugin, so a registration takes one argument:

```ts
import { createBackendPlugin } from "@checkstack/backend-api";
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend-api";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env.getExtensionPoint(notificationStrategyExtensionPoint).register(myStrategy);
      },
    });
  },
});
```

Frontend slots are filled from the `extensions` of `createFrontendPlugin`, built with `createSlotExtension` or `extensionScope({ plugin: pluginMetadata })` from `@checkstack/frontend-api`. See [Extension points and strategies](/checkstack/developer-guide/frontend/extension-points/).

Two rules apply to every contribution:

- Depend on the plugin that owns the extension point, never the other way round. See [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/).
- A contribution that people or agents can see or use must also be understandable to an AI agent. Descriptions and schemas are data, so declare them where the guide says to.

Rows marked "backend" are registered in a backend plugin and rows marked "frontend" in a frontend plugin.

## Checks and monitoring

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A health check strategy (a kind of check, such as HTTP or SQL) | `healthcheck.strategy` (`healthCheckStrategyExtensionPoint`) | backend | `@checkstack/healthcheck-backend-api` | [Health Check Strategy Development](/checkstack/developer-guide/backend/healthchecks/strategies/) |
| A collector (an extra metric probe inside a strategy's transport) | `healthcheck.collector` (`healthCheckCollectorExtensionPoint`) | backend | `@checkstack/healthcheck-backend-api` | [Collector Plugin Development](/checkstack/developer-guide/backend/healthchecks/collectors/) |
| Templates for a strategy another plugin owns | `healthcheck.template` (`healthCheckTemplateExtensionPoint`) | backend | `@checkstack/healthcheck-backend-api` | [Health Check Strategy Development](/checkstack/developer-guide/backend/healthchecks/strategies/) |
| A section of the check editor | `healthcheck.editor.section` (`HealthCheckEditorSectionSlot`), `healthcheck.editor.assignment-section` (`AssignmentSettingsSectionSlot`) | frontend | `@checkstack/healthcheck-common` | [Extend the health check editor](/checkstack/developer-guide/frontend/extend-health-check-editor/) |
| The viewer of a collector's result | `healthcheck.result-viewer` (`ResultViewerSlot`) | frontend | `@checkstack/healthcheck-common` | [Result viewer](/checkstack/developer-guide/frontend/result-viewer/) |
| Extras on a health check run or configuration page | `healthcheck.run-detail-extras` (`RunDetailExtrasSlot`), `healthcheck.config-details` (`HealthCheckConfigDetailsSlot`), `healthcheck.diagram` (`HealthCheckDiagramSlot`) | frontend | `@checkstack/healthcheck-common` | [Health check charts](/checkstack/developer-guide/frontend/healthcheck-charts/), [Extension catalog: healthcheck](/checkstack/developer-guide/reference/extension-catalog/healthcheck/) |
| A telemetry source type (pull or receive logs, metrics, traces) | `telemetry.source` (`telemetrySourceExtensionPoint`) | backend | `@checkstack/telemetry-backend-api` | [Telemetry sources and sinks](/checkstack/developer-guide/backend/telemetry-sources/) |
| A sink for a signal you own, and its feed for derived sources | `telemetry.sink` (`telemetrySinkExtensionPoint`), `telemetry.deriveTap` (`telemetryDeriveTapExtensionPoint`) | backend | `@checkstack/telemetry-backend-api` | [Telemetry sources and sinks](/checkstack/developer-guide/backend/telemetry-sources/) |
| A satellite capability (telemetry a satellite forwards) | `satellite.capability` (`satelliteCapabilityExtensionPoint`) | backend | `@checkstack/satellite-backend-api` | [Satellite telemetry](/checkstack/developer-guide/backend/satellite-telemetry/) |
| A tab on Explore > Logs, metrics and traces | `telemetry.signals-explorer.tab` (`SignalsExplorerTabSlot`) | frontend | `@checkstack/telemetry-common` | [Logs, metrics and traces tabs](/checkstack/developer-guide/frontend/signals-explorer/) |
| The dialog that creates a stream, for a page that needs one | `telemetry.create-stream` (`CreateStreamSlot`) | frontend | `@checkstack/telemetry-common` | [Logs, metrics and traces tabs](/checkstack/developer-guide/frontend/signals-explorer/#create-a-stream-from-another-page) |
| The Linked systems section of a stream | `telemetry.stream-system-links` (`StreamSystemLinksSlot`) | frontend | `@checkstack/telemetry-common` | [Stream to system links](/checkstack/developer-guide/backend/system-links/) |
| Trace correlations or a log event detail block | `tracestream.trace-correlations` (`TraceCorrelationsSlot`), `logstream.event-detail` (`LogEventDetailSlot`) | frontend | `@checkstack/tracestream-common`, `@checkstack/logstream-common` | [Trace correlation](/checkstack/developer-guide/backend/trace-correlation/) |

## Problems and triage

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A problem kind (something is broken, with a lifecycle and a story) | `problems.kind` (`problemKindExtensionPoint`) | backend | `@checkstack/problems-backend-api` | [Problems platform](/checkstack/developer-guide/backend/problems/) |
| A link type or a mute source for problems | `problems.linkType` (`problemLinkTypeExtensionPoint`), `problems.muteSource` (`problemMuteSourceExtensionPoint`) | backend | `@checkstack/problems-backend-api` | [Problems platform](/checkstack/developer-guide/backend/problems/) |
| Evidence, actions, notices and story links on the problem page | `problems.evidence` (`ProblemEvidenceSlot`), `problems.detail.actions` (`ProblemActionsSlot`), `problems.detail.notices` (`ProblemNoticeSlot`), `problems.story-links` (`ProblemStoryLinkSlot`) | frontend | `@checkstack/problems-common` | [Problems platform](/checkstack/developer-guide/backend/problems/) |
| Issues, tasks, scope or a timeline for triage | `triage.issueSource` (`triageIssueSourceExtensionPoint`), `triage.taskSource` (`triageTaskSourceExtensionPoint`), `triage.scope` (`triageScopeExtensionPoint`), `triage.timeline` (`triageTimelineExtensionPoint`), `triage.coverageGap` (`triageCoverageGapExtensionPoint`), `triage.responder` (`triageResponderExtensionPoint`) | backend | `@checkstack/triage-backend-api` | [Triage (issues, Home scopes and My tasks)](/checkstack/developer-guide/backend/triage/) |
| Record that someone saw a system's issues (you call it) | `triage.acknowledge` (`triageAcknowledgeExtensionPoint`) | backend | `@checkstack/triage-backend-api` | [Triage (issues, Home scopes and My tasks)](/checkstack/developer-guide/backend/triage/) |
| Extras in the triage table on Home | `triage.home.summary` (`TriageSummarySlot`), `triage.home.group-actions` (`TriageGroupActionsSlot`), `triage.home.group-detail` (`TriageGroupDetailSlot`), `triage.home.owner-assign` (`TriageOwnerAssignSlot`), `triage.home.no-systems` (`TriageNoSystemsSlot`) | frontend | `@checkstack/triage-common` | [Triage (issues, Home scopes and My tasks)](/checkstack/developer-guide/backend/triage/), [Extension catalog: triage](/checkstack/developer-guide/reference/extension-catalog/triage/) |
| A wall view for triage wall links | `triage.wallView` (`triageWallViewExtensionPoint`) | backend | `@checkstack/triage-backend-api` | [Dashboard wall snapshots](/checkstack/developer-guide/backend/dashboard-wall-snapshots/) |
| The page and the pickers of a wall link | `triage.wall-link.view` (`WallLinkViewSlot`), `triage.wall-link.environment-picker` (`WallLinkEnvironmentPickerSlot`) | frontend | `@checkstack/triage-common` | [Dashboard wall snapshots](/checkstack/developer-guide/backend/dashboard-wall-snapshots/) |
| Extras on an incident or maintenance page | `incident.actions` (`IncidentActionsSlot`), `incident.details` (`IncidentDetailsSlot`), `maintenance.details` (`MaintenanceDetailsSlot`) | frontend | `@checkstack/incident-common`, `@checkstack/maintenance-common` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/) |

## Notifications, on-call and integrations

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A notification channel (email, chat, push) | `notification.strategy` (`notificationStrategyExtensionPoint`) | backend | `@checkstack/notification-backend-api` | [Notification Strategies](/checkstack/developer-guide/backend/notifications/strategies/) |
| Followable targets and alert types your plugin owns | `notification.follow` (`notificationFollowExtensionPoint`) | backend | `@checkstack/notification-backend-api` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| A Follow button on your pages | `FollowButton`, `FollowStatesProvider` | frontend | `@checkstack/notification-frontend` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| Extra controls in the Follow menu for one alert type | `notification.follow-details` (`FollowDetailsSlot`) | frontend | `@checkstack/notification-common` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| An acknowledge button on a notification | `notification.acknowledgeAction` (`notificationAcknowledgeActionExtensionPoint`) | backend | `@checkstack/notification-backend-api` | [Digests, threads and interactive buttons](/checkstack/developer-guide/backend/notifications/digests-threads-interactions/) |
| Who may receive notifications about your resource type, and who received one | `notification.resourceAccess` (`notificationResourceAccessExtensionPoint`), `notification.audience` (`notificationAudienceExtensionPoint`) | backend | `@checkstack/notification-backend-api` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| The name and icon of what a notification is about | `notification.subject-kind` (`SubjectKindSlot`) | frontend | `@checkstack/notification-common` | [Notification Strategies](/checkstack/developer-guide/backend/notifications/strategies/) |
| An on-call schedule provider | `oncall.scheduleProvider` (`scheduleProviderExtensionPoint`) | backend | `@checkstack/oncall-backend-api` | [Writing an on-call schedule provider](/checkstack/developer-guide/backend/oncall-schedule-providers/) |
| A paging sync provider (mirrors pages to an external incident system) | `oncall.pagingSyncProvider` (`pagingSyncProviderExtensionPoint`) | backend | `@checkstack/oncall-backend-api` | [Writing a paging-sync provider](/checkstack/developer-guide/backend/oncall-paging-sync-providers/) |
| An integration provider (connections to an external system that automation actions use) | `integration.provider` (`integrationProviderExtensionPoint`) | backend | `@checkstack/integration-backend-api` | [Integration providers](/checkstack/developer-guide/backend/integrations/providers/), [Integration system](/checkstack/developer-guide/backend/integrations/system/) |

## Voice

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A voice provider (places phone calls) | `voice.provider` (`voiceProviderExtensionPoint`) | backend | `@checkstack/voice-backend-api` | [Voice platform](/checkstack/developer-guide/backend/voice/) |
| A node type for call flows (what it does) | `voice.flowNodeType` (`flowNodeTypeExtensionPoint`) | backend | `@checkstack/voice-backend-api` | [Voice platform](/checkstack/developer-guide/backend/voice/) |
| The editor of such a node type | `voice.flow-node-editor` (`FlowNodeEditorSlot`) | frontend | `@checkstack/voice-common` | [Voice platform](/checkstack/developer-guide/backend/voice/) |
| A speech engine: text to speech, speech to text | `voice.ttsEngine` (`ttsEngineExtensionPoint`), `voice.speechToText` (`speechToTextEngineExtensionPoint`), `voice.speechLibrary` (`speechLibraryExtensionPoint`) | backend | `@checkstack/voice-backend-api` | [Speech providers](/checkstack/developer-guide/backend/speech-providers/) |
| The assistant that talks on a call | `voice.callConversation` (`callConversationEngineExtensionPoint`) | backend | `@checkstack/voice-backend-api` | [Voice platform](/checkstack/developer-guide/backend/voice/) |

## Automation

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| An automation trigger, action or artifact type | `automation.trigger` (`automationTriggerExtensionPoint`), `automation.action` (`automationActionExtensionPoint`), `automation.artifactType` (`automationArtifactTypeExtensionPoint`) | backend | `@checkstack/automation-backend-api` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |
| A template filter | `automation.filter` (`automationFilterExtensionPoint`) | backend | `@checkstack/automation-backend-api` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |
| An example automation template | `automation.template` (`automationTemplateExtensionPoint`) | backend | `@checkstack/automation-backend-api` | [Automation templates](/checkstack/developer-guide/backend/automations/templates/) |
| An outcome over many systems, and a dimension to target them by | `automation.outcome` (`automationOutcomeExtensionPoint`), `automation.targetProvider` (`automationTargetProviderExtensionPoint`) | backend | `@checkstack/automation-backend-api` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |
| A reactive entity kind | `automation.entity` (`entityExtensionPoint`) | backend | `@checkstack/automation-backend-api` | [Entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/) |
| Links to your resources on automation pages | `automation.entity-links` (`AutomationEntityLinkSlot`) | frontend | `@checkstack/automation-common` | [Automation primitives reference](/checkstack/developer-guide/backend/automations/primitives/) |

## AI

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| An AI tool from a procedure | `ai` on the contract procedure (no registration) | common | `@checkstack/common` (`proc`) | [Tool registry](/checkstack/developer-guide/ai/tool-registry/), [Propose and apply](/checkstack/developer-guide/ai/propose-apply/) |
| A hand-authored AI tool (a workflow across procedures) | `ai.tool` (`aiToolExtensionPoint`) | backend | `@checkstack/ai-backend-api` | [Registering AI tools from a plugin](/checkstack/developer-guide/ai/registering-tools/) |
| A guidance section (how to use your tools well) | `ai.guidance` (`aiGuidanceExtensionPoint`) | backend | `@checkstack/ai-backend-api` | [Registering AI tools from a plugin](/checkstack/developer-guide/ai/registering-tools/) |
| A builtin skill (a reusable prompt) | `ai.skill` (`aiSkillExtensionPoint`) | backend | `@checkstack/ai-backend-api` | [AI skills](/checkstack/developer-guide/ai/skills/) |
| A script context (what a script can read where it runs) | `ai.scriptContext` (`aiScriptContextExtensionPoint`) | backend | `@checkstack/ai-backend-api` | [Context tools](/checkstack/developer-guide/ai/context-tools/) |
| A kind of scope for AI memories | `ai.systemScope` (`aiSystemScopeExtensionPoint`) | backend | `@checkstack/ai-backend-api` | [Assistant memory](/checkstack/developer-guide/ai/memory/) |
| The validator of configurations your registry owns | `ai.configRegistryValidator` (`configRegistryValidatorExtensionPoint`) | backend | `@checkstack/backend-api` | [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/) |

## Dashboards, status pages and embeds

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A dashboard data source or widget, visible to AI agents | `dashboards.block` (`dashboardBlockExtensionPoint`) | backend | `@checkstack/dashboards-backend-api` | [Dashboard data sources and visualizations](/checkstack/developer-guide/frontend/dashboards/) |
| A dashboard data source (query editor and runner) or visualization | `dashboards.data-source` (`DashboardDataSourceSlot`), `dashboards.visualization` (`DashboardVisualizationSlot`) | frontend | `@checkstack/dashboards-common` | [Dashboard data sources and visualizations](/checkstack/developer-guide/frontend/dashboards/) |
| Panels of a dashboard template | `dashboards.template-panels` (`DashboardTemplatePanelsSlot`) | frontend | `@checkstack/dashboards-common` | [Dashboard data sources and visualizations](/checkstack/developer-guide/frontend/dashboards/) |
| A status page widget type | `statuspage.widgetType` (`statusWidgetTypeExtensionPoint`) | backend | `@checkstack/status-page-backend-api` | [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| The renderer and the editor parts of a status page widget | `statuspage.widget-renderer` (`StatusWidgetRendererSlot`), `statuspage.widget-editor-part` (`StatusWidgetEditorPartSlot`) | frontend | `@checkstack/status-page-common` | [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| A public detail page of an item a widget links to | `statuspage.public-event-detail` (`PublicEventDetailSlot`) | frontend | `@checkstack/status-page-common` | [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| A scope picker in the status page builder | `statuspage.builder.scope-source` (`StatusPageScopeSourceSlot`) | frontend | `@checkstack/status-page-common` | [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| A widget for other sites (Backstage), and the links from their entities to your resources | `embed.widget` (`widgetExtensionPoint`), `embed.entityLink` (`entityLinkProviderExtensionPoint`) | backend | `@checkstack/embed-backend-api` | [Backstage interface](/checkstack/developer-guide/integrations/backstage-interface/) |

## Catalog and system page

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A tab on the system page, or a section in another plugin's tab | `catalog.system-tabs` (`SystemTabsSlot`), `catalog.system-tab-sections` (`SystemTabSectionsSlot`) | frontend | `@checkstack/catalog-common` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/), [Plugin UX hooks](/checkstack/developer-guide/frontend/plugin-ux-hooks/) |
| A card, rail section, header action, badge or settings section on the system page | `catalog.system-overview-cards` (`SystemOverviewCardsSlot`), `catalog.system-rail-sections` (`SystemRailSectionsSlot`), `catalog.system-actions-menu` (`SystemActionsSlot`), `catalog.system-state-badges` (`SystemStateBadgesSlot`), `catalog.system-settings-sections` (`SystemSettingsSectionsSlot`) | frontend | `@checkstack/catalog-common` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/), [Plugin UX hooks](/checkstack/developer-guide/frontend/plugin-ux-hooks/) |
| Actions on the systems list (one system or many) | `catalog.system-actions` (`CatalogSystemActionsSlot`), `catalog.system-bulk-actions` (`CatalogSystemBulkActionsSlot`) | frontend | `@checkstack/catalog-common` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/) |
| Health, data and cells of the catalog browse and groups pages | `catalog.browse-health` (`CatalogBrowseHealthSlot`), `catalog.browse-data-boundary` (`CatalogBrowseDataBoundarySlot`), `catalog.group-row` (`CatalogGroupRowSlot`) | frontend | `@checkstack/catalog-common` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/), [Extension catalog: catalog](/checkstack/developer-guide/reference/extension-catalog/catalog/) |
| A source for the system hub (situation and recent activity) | `catalog.systemHub` (`systemHubExtensionPoint`) | backend | `@checkstack/catalog-backend-api` | [System hub](/checkstack/developer-guide/backend/system-hub/) |

## App shell, Home and forms

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A section, a line or a warning on Home | `core.home.section` (`HomeSectionSlot`), `core.home.top` (`HomeTopSlot`), `core.home.verdict-warning` (`HomeVerdictWarningSlot`) | frontend | `@checkstack/frontend-api` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/) |
| A widget of the dashboards widget picker | `core.dashboard.widget` (`DashboardSlot`) | frontend | `@checkstack/frontend-api` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/) |
| The renderer of a field kind | `core.forms.field-renderer` (`FieldRendererSlot`) | frontend | `@checkstack/frontend-api` | [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/) |
| The options of a dropdown field, on any form | `core.forms.options-resolver` (`OptionsResolverSlot`) | frontend | `@checkstack/frontend-api` | [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/) |
| A banner, a badge or a count in the app shell | `core.shell.banner` (`AppBannerSlot`), `core.shell.ia-badge` (`IaBadgeSlot`), `core.shell.landing.stat` (`IaLandingStatSlot`), `core.shell.nav-item.decorator` (`NavItemDecoratorSlot`) | frontend | `@checkstack/frontend-api` | [App shell](/checkstack/developer-guide/frontend/app-shell/) |
| A component without UI that runs once in the shell | `core.shell.headless` (`ShellHeadlessSlot`), `core.shell.app-status` (`AppStatusSlot`) | frontend | `@checkstack/frontend-api` | [App shell](/checkstack/developer-guide/frontend/app-shell/) |
| An entry of the top bar, the user menu or the page title row | `core.shell.topbar.actions` (`TopBarActionsSlot`), `core.shell.topbar.scope` (`TopBarScopeSlot`), `core.shell.topbar.search` (`TopBarSearchSlot`), `core.shell.user-menu.items` (`UserMenuItemsSlot`), `core.page.actions` (`PageActionsSlot`) | frontend | `@checkstack/frontend-api` | [App shell](/checkstack/developer-guide/frontend/app-shell/) |
| A panel, a sidebar mode or client-side palette rows | `core.shell.right-panel` (`ShellRightPanelSlot`), `core.shell.sidebar.mode` (`SidebarModeSlot`), `core.shell.sidebar.top` (`SidebarTopBandSlot`), `core.shell.palette.results` (`PaletteResultsSlot`) | frontend | `@checkstack/frontend-api` | [App shell](/checkstack/developer-guide/frontend/app-shell/) |
| Reload your queries on another plugin's signals | `core.signals.foreign` (`ForeignSignalsSlot`) | frontend | `@checkstack/frontend-api` | [Query Invalidation](/checkstack/developer-guide/frontend/query-invalidation/) |
| The frame of the settings area (the platform fills it, one filler only) | `core.settings.shell` (`SettingsShellSlot`) | frontend | `@checkstack/frontend-api` | [Extension catalog: frontend-api (part 1 of 2)](/checkstack/developer-guide/reference/extension-catalog/frontend-api/) |
| A section of the About page | `about.sections` (`AboutSectionsSlot`) | frontend | `@checkstack/about-common` | [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/) |
| A welcome tour chapter: its steps | `tips.tour.chapters` (`TourChaptersSlot`) | frontend | `@checkstack/tips-common` | [Adding a tour chapter](/checkstack/developer-guide/frontend/tour-chapters/) |
| A welcome tour chapter: its progress on the server | `tips.tourChapter` (`tourChapterExtensionPoint`) | backend | `@checkstack/tips-backend-api` | [Adding a tour chapter](/checkstack/developer-guide/frontend/tour-chapters/) |

## Platform services

| Contribute | Extension point or slot | Side | Import from | Guide |
| --- | --- | --- | --- | --- |
| A GitOps entity kind or a repository provider | `gitops.entityKind` (`entityKindExtensionPoint`), `gitops.providerType` (`gitopsProviderTypeExtensionPoint`) | backend | `@checkstack/gitops-backend-api` | [GitOps Entity Kinds](/checkstack/developer-guide/backend/gitops/entity-kinds/) |
| A secret backend (Vault, a cloud store) | `secrets.backend` (`secretBackendExtensionPoint`) | backend | `@checkstack/secrets-backend-api` | [Secrets platform](/checkstack/developer-guide/backend/secrets/) |
| Report the secret references your plugin stores | `secrets.reference` (`secretReferenceExtensionPoint`) | backend | `@checkstack/secrets-backend-api` | [Secrets platform](/checkstack/developer-guide/backend/secrets/) |
| Say what uses an integration connection, before it is deleted | `integration.connectionUsage` (`connectionUsageExtensionPoint`) | backend | `@checkstack/integration-backend-api` | [Integration providers](/checkstack/developer-guide/backend/integrations/providers/) |
| A search provider (commands, results, settings in the palette) | `command.searchProvider` (`searchProviderExtensionPoint`) | backend | `@checkstack/command-backend-api` | [Command Palette & Search](/checkstack/developer-guide/backend/command-palette/) |
| Report what runs as an API application before it is deleted | `auth.applicationUsage` (`applicationUsageExtensionPoint`) | backend | `@checkstack/auth-backend-api` | [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/) |
| An authentication strategy, or a channel for its link codes | `auth.strategy` (`authStrategyExtensionPoint`), `auth.linkCodeChannel` (`linkCodeChannelExtensionPoint`) | backend | `@checkstack/auth-backend-api` | [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/) |
| The sign-in step of a method and a section of the team page | `auth.sign-in-method` (`SignInMethodSlot`), `auth.team-detail.sections` (`TeamDetailSectionsSlot`) | frontend | `@checkstack/auth-common` | [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/), [Extension Points and Strategies](/checkstack/developer-guide/frontend/extension-points/) |
| A queue backend | `queue.backend` (`queueBackendExtensionPoint`) | backend | `@checkstack/backend-api` | [Queue system](/checkstack/developer-guide/backend/queue-system/) |
| A cache backend | `cache.backend` (`cacheBackendExtensionPoint`) | backend | `@checkstack/backend-api` | [Cache System](/checkstack/developer-guide/backend/cache-system/) |
| A storage adapter (S3, a folder, a database) | `storage.adapter` (`storageAdapterExtensionPoint`) | backend | `@checkstack/storage-backend-api` | [Storage platform](/checkstack/developer-guide/backend/storage/) |
| A source to install plugins from | `pluginmanager.installer` (`pluginInstallerExtensionPoint`) | backend | `@checkstack/backend-api` | [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/) |
| Pages on a custom domain or a public path | `core.publicHost` (`publicHostResolverExtensionPoint`), `core.publicPath` (`publicPathExtensionPoint`) | backend | `@checkstack/backend-api` | [App boot and the bootstrap contract](/checkstack/developer-guide/frontend/app-boot/), [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| A pinned download for installs without internet access | `outbound-proxy.pinnedArtifact` (`pinnedArtifactExtensionPoint`) | backend | `@checkstack/outbound-proxy-backend-api` | [Outbound network and verified downloads](/checkstack/developer-guide/backend/outbound-network/) |
| A notice about what an upgrade changed | `updates.upgradeNotice` (`upgradeNoticeExtensionPoint`) | backend | `@checkstack/updates-backend-api` | [Upgrade notices](/checkstack/developer-guide/backend/upgrade-notices/) |
| A usage metric for opt-in usage reporting | `usage-reporting.metric` (`usageMetricsExtensionPoint`) | backend | `@checkstack/usage-reporting-backend-api` | [Usage reporting internals](/checkstack/developer-guide/backend/usage-reporting/) |

## Your own pages, settings and data

These are not extension points of another plugin. They are the building blocks every plugin declares for itself.

| Contribute | Declare with | Import from | Guide |
| --- | --- | --- | --- |
| A page | `createRoutes` with an `ia` placement in `common`, then `routes` with a `load` and a `gate` in `createFrontendPlugin` | `@checkstack/common`, `@checkstack/frontend-api` | [Frontend routing](/checkstack/developer-guide/frontend/routing/), [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) |
| A settings page or a section of another plugin's page | `defineSettingsPage`, `settingsRouteMap`, `defineSettingsSection`; `settings: { pages, sections }` on `createFrontendPlugin` | `@checkstack/common`, `@checkstack/frontend-api` | [Settings descriptors](/checkstack/developer-guide/frontend/settings/) |
| A stored setting with get and update procedures | `defineSettings` in `common`, `env.registerSettings` in the backend | `@checkstack/common`, `@checkstack/backend-api` | [Plugin settings](/checkstack/developer-guide/backend/settings/) |
| A team-scopable resource and its access rules | `defineResource`, `env.registerResource` | `@checkstack/common`, `@checkstack/backend-api` | [Capabilities and rule levels](/checkstack/developer-guide/backend/capabilities/), [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/) |
| A slot extension in another plugin's UI | `createSlotExtension`, `extensionScope`, `defineSystemTab` | `@checkstack/frontend-api`, the slot owner's `*-common` | [Extension points and strategies](/checkstack/developer-guide/frontend/extension-points/) |
| A scheduled job or a queue worker | `env.registerJob`, `env.registerWorker` | `@checkstack/backend-api` | [Queue system](/checkstack/developer-guide/backend/queue-system/) |
| Realtime updates | `createSignal`, `proc({ emits })` | `@checkstack/signal-common` (`createSignal`), `@checkstack/common` (`proc`) | [Signals](/checkstack/developer-guide/backend/signals/) |
| A new extension point of your own | `createExtensionPoint` | `@checkstack/backend-api` | [Registries and extension points](/checkstack/developer-guide/backend/registries/) |

## Find what is registered on an instance

The catalog lists what the code defines. For what is actually registered on a running instance, use the discovery tools: `ai.findTools` and the read tools of each area (for example `dashboards.getBuildingBlocks`, `automation.listCapabilities` and `healthcheck.listCapabilities`) list the parts available on that instance, including those contributed by installed plugins.
