---
title: "How to contribute X"
description: "A task-oriented index of everything a plugin can contribute: the extension point or slot, the package to import from and the guide that explains it."
sidebar:
  order: 1
---

Pick the thing you want to add, find its row, and follow the guide. Each row names the extension point or slot id (the pages of the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) hold the full interface, the owning file and a usage example), the package you import it from, and the guide that explains it in depth. This page is an index, not a second copy of the guides.

If you have not written a plugin yet, start with [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/).

## How contributing works

Backend extension points are filled in `register(env)` of a backend plugin. Every extension point handle is already bound to your plugin, so a registration takes one argument:

```ts
import { createBackendPlugin } from "@checkstack/backend-api";
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend-api";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env
      .getExtensionPoint(notificationStrategyExtensionPoint)
      .register(myStrategy);
  },
});
```

Frontend slots are filled from the `extensions` of `createFrontendPlugin`, built with `createSlotExtension` or `extensionScope({ plugin: pluginMetadata })` from `@checkstack/frontend-api`. See [Extension points and strategies](/checkstack/developer-guide/frontend/extension-points/).

Two rules apply to every contribution:

- Depend on the plugin that owns the extension point, never the other way round. See [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/).
- A contribution that people or agents can see or use must also be understandable to an AI agent. Descriptions and schemas are data, so declare them where the guide says to.

Rows marked "backend" are registered in a backend plugin and rows marked "frontend" in a frontend plugin.

## Checks and monitoring

| Contribute | Extension point or slot | Import from | Guide |
| --- | --- | --- | --- |
| A health check strategy (a kind of check, such as HTTP or SQL) | `healthcheck.strategy`, `healthCheckStrategyExtensionPoint` (backend) | `@checkstack/healthcheck-backend-api` | [Strategies](/checkstack/developer-guide/backend/healthchecks/strategies/) |
| A collector (an extra metric probe inside a strategy's transport) | `healthcheck.collector`, `healthCheckCollectorExtensionPoint` (backend) | `@checkstack/healthcheck-backend-api` | [Collectors](/checkstack/developer-guide/backend/healthchecks/collectors/) |
| A telemetry source type (pull or receive logs, metrics, traces) | `telemetry.source`, `telemetrySourceExtensionPoint` (backend) | `@checkstack/telemetry-backend-api` | [Telemetry sources and sinks](/checkstack/developer-guide/backend/telemetry-sources/) |
| A sink for a signal you own | `telemetry.sink`, `telemetrySinkExtensionPoint` (backend) | `@checkstack/telemetry-backend-api` | [Telemetry sources and sinks](/checkstack/developer-guide/backend/telemetry-sources/) |
| A satellite capability (telemetry a satellite forwards) | `satellite.capability`, `satelliteCapabilityExtensionPoint` (backend) | `@checkstack/satellite-backend` | [Satellite telemetry](/checkstack/developer-guide/backend/satellite-telemetry/) |
| Extras on a health check run or configuration page | `healthcheck.run-detail-extras`, `healthcheck.config-details`, `healthcheck.diagram` (frontend) | `@checkstack/healthcheck-common`, `@checkstack/healthcheck-frontend` | [Health check charts](/checkstack/developer-guide/frontend/healthcheck-charts/), [Healthcheck catalog page](/checkstack/developer-guide/reference/extension-catalog/healthcheck/) |
| A tab on the Signals explorer | `telemetry.signals-explorer.tab` (frontend) | `@checkstack/telemetry-common` | [Signals explorer](/checkstack/developer-guide/frontend/signals-explorer/) |

Catalog pages: [backend-api](/checkstack/developer-guide/reference/extension-catalog/backend-api/), [telemetry](/checkstack/developer-guide/reference/extension-catalog/telemetry/), [satellite](/checkstack/developer-guide/reference/extension-catalog/satellite-backend-api/), [healthcheck](/checkstack/developer-guide/reference/extension-catalog/healthcheck/).

## Notifications and integrations

| Contribute | Extension point or slot | Import from | Guide |
| --- | --- | --- | --- |
| A notification channel (email, chat, push) | `notification.strategy`, `notificationStrategyExtensionPoint` (backend) | `@checkstack/notification-backend` | [Notification strategies](/checkstack/developer-guide/backend/notifications/strategies/) |
| Followable targets and alert types your plugin owns | `notification.follow`, `notificationFollowExtensionPoint` (backend) | `@checkstack/notification-backend` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| A Follow button on your pages | `FollowButton`, `FollowStatesProvider` (components) | `@checkstack/notification-frontend` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| Extra controls in the Follow menu for one alert type | `notification.follow-details`, `FollowDetailsSlot` (frontend) | `@checkstack/notification-common` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| An acknowledge button on a notification | `notification.acknowledgeAction`, `notificationAcknowledgeActionExtensionPoint` (backend) | `@checkstack/backend-api` | [Digests, threads and interactions](/checkstack/developer-guide/backend/notifications/digests-threads-interactions/) |
| Who may receive notifications about your resource type | `notification.resourceAccess`, `notificationResourceAccessExtensionPoint` (backend) | `@checkstack/notification-backend` | [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) |
| An integration provider (connections to an external system that automation actions use) | `integration.provider`, `integrationProviderExtensionPoint` (backend) | `@checkstack/integration-backend-api` | [Integration providers](/checkstack/developer-guide/backend/integrations/providers/), [Integration system](/checkstack/developer-guide/backend/integrations/system/) |

Catalog pages: [notification](/checkstack/developer-guide/reference/extension-catalog/notification/), [integration](/checkstack/developer-guide/reference/extension-catalog/integration-backend-api/).

## Automation

| Contribute | Extension point or slot | Import from | Guide |
| --- | --- | --- | --- |
| An automation trigger | `automation.trigger`, `automationTriggerExtensionPoint` (backend) | `@checkstack/automation-backend` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |
| An automation action | `automation.action`, `automationActionExtensionPoint` (backend) | `@checkstack/automation-backend` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |
| An artifact type (a typed payload actions produce and consume) | `automation.artifactType`, `automationArtifactTypeExtensionPoint` (backend) | `@checkstack/automation-backend` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |
| A template filter | `automation.filter`, `automationFilterExtensionPoint` (backend) | `@checkstack/automation-backend` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |
| An example automation template | `automation.template`, `automationTemplateExtensionPoint` (backend) | `@checkstack/automation-backend` | [Templates](/checkstack/developer-guide/backend/automations/templates/) |
| A reactive entity kind | `automation.entity`, `entityExtensionPoint` (backend) | `@checkstack/automation-backend` | [Entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/) |
| Dropdown options for the automation editor | `automation.editor.options-resolvers` (frontend) | `@checkstack/automation-common` | [Extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) |

Catalog page: [automation](/checkstack/developer-guide/reference/extension-catalog/automation/).

## AI

| Contribute | Extension point or slot | Import from | Guide |
| --- | --- | --- | --- |
| An AI tool from a procedure | `meta.ai` on the contract procedure (no registration) | `@checkstack/common` (`proc`) | [Tool registry](/checkstack/developer-guide/ai/tool-registry/), [Propose and apply](/checkstack/developer-guide/ai/propose-apply/) |
| A hand-authored AI tool (a workflow across procedures) | `ai.tool`, `aiToolExtensionPoint` (backend) | `@checkstack/ai-backend` | [Registering AI tools](/checkstack/developer-guide/ai/registering-tools/) |
| A guidance section (how to use your tools well) | `ai.guidance`, `aiGuidanceExtensionPoint` (backend) | `@checkstack/ai-backend` | [Registering AI tools](/checkstack/developer-guide/ai/registering-tools/) |
| A builtin skill (a reusable prompt) | `ai.skill`, `aiSkillExtensionPoint` (backend) | `@checkstack/ai-backend` | [Skills](/checkstack/developer-guide/ai/skills/) |

Catalog page: [ai](/checkstack/developer-guide/reference/extension-catalog/ai-backend-api/). Anything a user can do in your UI must be discoverable, understandable, proposable and editable by an agent; the checks are `bun run check:ai-exposure` in the monorepo and `bun run doctor` in a standalone plugin.

## Dashboards and status pages

| Contribute | Extension point or slot | Import from | Guide |
| --- | --- | --- | --- |
| A dashboard data source or widget, visible to AI agents (backend) | `dashboards.block`, `dashboardBlockExtensionPoint` (backend) | `@checkstack/dashboards-backend-api` | [Dashboard data sources and visualizations](/checkstack/developer-guide/frontend/dashboards/) |
| A dashboard data source (query editor and runner) | `dashboards.data-source`, `DashboardDataSourceSlot` (frontend) | `@checkstack/dashboards-common` | [Dashboard data sources and visualizations](/checkstack/developer-guide/frontend/dashboards/) |
| A dashboard visualization | `dashboards.visualization`, `DashboardVisualizationSlot` (frontend) | `@checkstack/dashboards-common` | [Dashboard data sources and visualizations](/checkstack/developer-guide/frontend/dashboards/) |
| A status page widget type | `statuspage.widgetType`, `statusWidgetTypeExtensionPoint` (backend) | `@checkstack/status-page-backend-api` | [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| The renderer of a status page widget | `statuspage.widget-renderer`, `StatusWidgetRendererSlot` (frontend) | `@checkstack/status-page-common` | [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| A scope picker in the status page builder | `statuspage.builder.scope-source` (frontend) | `@checkstack/status-page-common` | [Status pages](/checkstack/developer-guide/architecture/status-pages/) |
| A wall view for triage wall links | `triage.wallView`, `triageWallViewExtensionPoint` (backend) | `@checkstack/triage-backend-api` | [Dashboard wall snapshots](/checkstack/developer-guide/backend/dashboard-wall-snapshots/) |

Catalog pages: [dashboards](/checkstack/developer-guide/reference/extension-catalog/dashboards/), [status-page](/checkstack/developer-guide/reference/extension-catalog/status-page/), [triage](/checkstack/developer-guide/reference/extension-catalog/triage/).

## Catalog, system page and triage

| Contribute | Extension point or slot | Import from | Guide |
| --- | --- | --- | --- |
| A tab, card, action or section on the system page | `catalog.system-tabs` (`SystemTabsSlot`), `system-overview-cards`, `system-actions-menu`, `system-settings-sections` (frontend) | `@checkstack/catalog-common` | [Extension points and strategies](/checkstack/developer-guide/frontend/extension-points/), [Plugin UX hooks](/checkstack/developer-guide/frontend/plugin-ux-hooks/) |
| A source for the system hub (situation and recent activity) | `catalog.systemHub`, `systemHubExtensionPoint` (backend) | `@checkstack/catalog-backend-api` | [System hub](/checkstack/developer-guide/backend/system-hub/) |
| Issues, tasks, scope or a timeline for triage | `triage.issueSource`, `triage.taskSource`, `triage.scope`, `triage.systemDirectory`, `triage.timeline`, `triage.coverageGap`, `triage.acknowledge` (backend) | `@checkstack/triage-backend-api` | [Triage](/checkstack/developer-guide/backend/triage/) |
| Extras on an incident or maintenance page | `incident.details`, `maintenance.details` (frontend) | `@checkstack/incident-common`, `@checkstack/maintenance-common` | [Frontend plugins](/checkstack/developer-guide/frontend/plugins/), [Incident catalog page](/checkstack/developer-guide/reference/extension-catalog/incident/) |
| Trace correlations or a log event detail block | `tracestream.trace-correlations`, `logstream.event-detail` (frontend) | `@checkstack/tracestream-common`, `@checkstack/logstream-common` | [Trace correlation](/checkstack/developer-guide/backend/trace-correlation/) |

Catalog pages: [catalog](/checkstack/developer-guide/reference/extension-catalog/catalog/), [triage](/checkstack/developer-guide/reference/extension-catalog/triage/), [incident](/checkstack/developer-guide/reference/extension-catalog/incident/), [maintenance](/checkstack/developer-guide/reference/extension-catalog/maintenance/).

## Platform services

| Contribute | Extension point or slot | Import from | Guide |
| --- | --- | --- | --- |
| A GitOps entity kind | `gitops.entityKind`, `entityKindExtensionPoint` (backend) | `@checkstack/gitops-backend-api` | [GitOps entity kinds](/checkstack/developer-guide/backend/gitops/entity-kinds/) |
| A secret backend (Vault, a cloud store) | `secrets.backend`, `secretBackendExtensionPoint` (backend) | `@checkstack/secrets-backend-api` | [Secrets platform](/checkstack/developer-guide/backend/secrets/) |
| Report the secret references your plugin stores | `secrets.reference`, `secretReferenceExtensionPoint` (backend) | `@checkstack/secrets-backend-api` | [Secrets platform](/checkstack/developer-guide/backend/secrets/) |
| A search provider (commands, results, settings in the palette) | `command.searchProvider`, `searchProviderExtensionPoint` (backend) | `@checkstack/command-backend-api` | [Command palette and search](/checkstack/developer-guide/backend/command-palette/) |
| An authentication strategy | `auth.strategy`, `authStrategyExtensionPoint` (backend) | `@checkstack/auth-backend-api` | [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/) |
| A queue backend | `queue.backend`, `queueBackendExtensionPoint` (backend) | `@checkstack/backend-api` | [Queue system](/checkstack/developer-guide/backend/queue-system/) |
| A cache backend | `cache.backend`, `cacheBackendExtensionPoint` (backend) | `@checkstack/backend-api` | [Cache system](/checkstack/developer-guide/backend/cache-system/) |
| A storage adapter (S3, a folder, a database) | `storage.adapter`, `storageAdapterExtensionPoint` (backend) | `@checkstack/storage-backend-api` | [Storage platform](/checkstack/developer-guide/backend/storage/) |
| A usage metric for opt-in usage reporting | `usage-reporting.metric`, `usageMetricsExtensionPoint` (backend) | `@checkstack/usage-reporting-backend-api` | [Usage reporting internals](/checkstack/developer-guide/backend/usage-reporting/) |
| A welcome tour chapter | `tour:` on `createFrontendPlugin`, `tips.tourChapter`, `tourChapterExtensionPoint` (backend) | `@checkstack/tips-common`, `@checkstack/tips-backend-api` | [Adding a tour chapter](/checkstack/developer-guide/frontend/tour-chapters/) |

Catalog pages: [gitops](/checkstack/developer-guide/reference/extension-catalog/gitops-backend-api/), [secrets-backend-api](/checkstack/developer-guide/reference/extension-catalog/secrets-backend-api/), [command](/checkstack/developer-guide/reference/extension-catalog/command-backend-api/), [auth](/checkstack/developer-guide/reference/extension-catalog/auth/), [usage-reporting](/checkstack/developer-guide/reference/extension-catalog/usage-reporting-backend-api/), [tips](/checkstack/developer-guide/reference/extension-catalog/tips/).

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
