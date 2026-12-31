---
title: "Dependency direction"
description: Platform packages never import domain packages, and domain frontends and backends never import each other. How to invert a wrong dependency, and the guards.
---

Dependencies in the monorepo flow one way only: from the specific to the general. A platform package (the cross-cutting mechanism other plugins plug into) must never import a domain package (a concrete capability such as the catalog or health checks). If you feel the urge to add such an import, invert it.

## The layers

| Layer | Examples | May depend on |
| --- | --- | --- |
| Foundation | `common`, `backend-api`, `frontend-api`, `ui` | Foundation |
| Platform | `auth`, `automation`, `ai`, `integration`, `command`, `status-page`, `triage`, `satellite`, `notification`, `gitops`, `secrets`, `script-packages`, `telemetry`, `usage-reporting`, `problems`, `embed`, and the shell and infrastructure plugins `about`, `api-docs`, `cache`, `navigation`, `pluginmanager`, `queue`, `settings`, `signal`, `theme`, `tips`, `test-utils` | Platform, foundation |
| Domain | `catalog`, `healthcheck`, `incident`, `maintenance`, `slo`, `anomaly`, `dependency`, `logstream`, `metricstream`, `tracestream`, `announcement`, `dashboards`, `dashboard`, `k8s-events`, and every package under `plugins/` | Domain, platform, foundation |

> [!NOTE]
> There is no exception list. When a platform package must react to a domain resource being deleted, it subscribes to the generic `core.resource.deleted` hook from `@checkstack/backend-api` (see [Resource deletion](#resource-deletion)); it never imports a catalog package.

`dashboards` is a domain feature: per-system dashboards, system pickers and the system hub tab bind it to catalog. The widget extension points it owns are filled by peer domain plugins, which is a same-layer dependency.

Every `core/<name>-(common|backend|frontend)` plugin is in exactly one list; the check fails on an unclassified one, so a new core plugin must pick its layer. Tests count too: a platform package's tests use a local fixture plugin (for example `core/tips-frontend/src/testing/`), never a real domain package.

The rule covers all three flavors of a plugin (`-common`, `-backend`, `-frontend`). A platform `-common` package importing a domain `-common` "just for a type" is the same error. The bare `@checkstack/satellite` package is the satellite agent, which runs checks and legitimately depends on the strategies it executes, so it is not part of the platform layer.

## Domain frontends and backends are leaves

A domain plugin's `*-frontend` must not depend on, or import, another domain plugin's `*-frontend`, and a domain plugin's `*-backend` must not depend on, or import, another domain plugin's `*-backend`. A domain package may use other domain plugins' `*-common` and `*-backend-api` packages, platform packages, and the foundation packages. What two domain packages share belongs in the owner's contract.

For frontends that is the owning plugin's `*-common`:

- a slot definition and its context type (`HealthCheckEditorSectionSlot` lives in `healthcheck-common`, so `anomaly-frontend` fills it without importing `healthcheck-frontend`),
- a pure helper or a hook over the plugin's own contract (`useCatalogEntryActions` and `environmentToPreviewFields` live in `catalog-common`),
- or a slot the other plugin fills: the system badge data providers are owned by each plugin (`SystemHealthBadgeDataProvider`, `SystemIncidentBadgeDataProvider`, `SystemMaintenanceBadgeDataProvider`) and mounted through `CatalogBrowseDataBoundarySlot`, and the catalog fills telemetry's `StreamSystemLinksSlot` with the linked-systems picker.

### Backend contract packages

For backends it is the owning plugin's `*-backend-api` package (`checkstack.type: "backend-api"`), the backend equivalent of `*-common`. It holds the extension points, hook definitions, contributor and reader interfaces and constants that other plugins' backends import, and no implementation. The owning backend implements the contract and does not re-export it.

| Package | Exports | Imported by |
| --- | --- | --- |
| `@checkstack/catalog-backend-api` | `systemHubExtensionPoint`, `defineSystemHubChangeHook`, `SystemHubContributor` and the other system hub types, `defineSituationRelay`, `withSystemSituationRelay`, `CATALOG_SYSTEM_ENTITY_KIND`, `CATALOG_GROUP_ENTITY_KIND`, `onCatalogResourceDeleted` | `healthcheck`, `slo`, `anomaly`, `dependency`, `incident`, `maintenance`, `logstream`, `metricstream`, `tracestream`, `dashboards` |
| `@checkstack/healthcheck-backend-api` | `healthCheckStrategyExtensionPoint`, `healthCheckCollectorExtensionPoint`, `HealthCheckStrategy`, `HealthCheckStrategyBase`, the collector contract, `healthcheckServices`, `healthCheckHooks`, `HEALTH_ENTITY_KIND`, `classifyHealthChange`, the health entity id helpers | `slo`, `anomaly`, `dependency`, `satellite`, `logstream`, `metricstream`, `tracestream`, `collector-hardware` and every health-check strategy plugin |
| `@checkstack/dashboards-backend-api` | `dashboardBlockExtensionPoint`, the block types, `DashboardSnapshotReader`, `DashboardWidgetSnapshotReader` and their read args and results | `healthcheck`, `slo`, `metricstream`, `logstream`, `tracestream`, `maintenance`, `announcement` |
| `@checkstack/ai-backend-api` | `aiToolExtensionPoint`, the skill, guidance, script-context and system-scope extension points, `ToolValidationError`, `RegisteredAiTool`, `aiHooks` | most plugins that project read procedures as AI tools |
| `@checkstack/satellite-backend-api` | `satelliteCapabilityExtensionPoint`, `satelliteCheckBridgeExtensionPoint`, `SatelliteCapabilityHandler`, `SatelliteCapabilityRegistry`, `AdvertisedCapability`, `SatelliteCheckBridge`, `SatelliteCheckBridgeRegistry` | `healthcheck`, `logstream`, `metricstream`, `tracestream`, `telemetry` |
| `@checkstack/auth-backend-api` | the sign-in strategy and link-code channel extension points and the helpers a strategy plugin needs | `notification`, `triage` and the auth strategy plugins |
| `@checkstack/automation-backend-api` | the trigger, action, artifact-type, filter, template, outcome and target-dimension extension points, the `define*` helpers, `automationPrimitiveIds`, `automationHooks` | every domain plugin that contributes automation primitives |
| `@checkstack/command-backend-api` | `searchProviderExtensionPoint`, the command and settings contribution types | nearly every plugin with a settings page or searchable entities |
| `@checkstack/embed-backend-api` | the widget and entity-link extension points and their definition types | `catalog`, `healthcheck`, `incident`, `maintenance`, `slo`, `problems`, `anomaly`, `dashboards`, `backstage` |
| `@checkstack/gitops-backend-api` | `entityKindExtensionPoint`, `gitopsProviderTypeExtensionPoint`, the kind and provider-type definition types, `gitopsHooks` | every plugin that contributes GitOps kinds, and the provider-type plugins |
| `@checkstack/notification-backend-api` | the strategy (channel) extension point, the audience, follow, resource-access and acknowledge extension points, the delivery hooks, markdown and render helpers | every plugin that notifies, and the channel plugins |
| `@checkstack/oncall-backend-api` | `scheduleProviderExtensionPoint` and `pagingSyncProviderExtensionPoint` | the on-call provider plugins |
| `@checkstack/outbound-proxy-backend-api` | `outboundNetworkRef`, `pinnedArtifactExtensionPoint` | `voice`, `updates`, `usage-reporting`, `speech-openai-compatible` |
| `@checkstack/problems-backend-api` | `problemKindExtensionPoint`, `problemLinkTypeExtensionPoint`, `problemMuteSourceExtensionPoint`, `defineProblemKind`, `deferProblemKind` | every plugin that reports problems |
| `@checkstack/secrets-backend-api` | the secret backend and secret reference extension points | `automation`, `gitops`, `healthcheck`, `integration`, `telemetry` and the secret backend plugins |
| `@checkstack/status-page-backend-api` | `statusWidgetTypeExtensionPoint` and its definition types, the status page hooks | `healthcheck`, `incident`, `maintenance`, `announcement`, `catalog` |
| `@checkstack/storage-backend-api` | `storageServiceRef`, the storage adapter extension point, the namespace and object types | `script-packages`, `voice` and the storage adapter plugins |
| `@checkstack/telemetry-backend-api` | the source-type, sink and deriveTap extension points, the telemetry hooks | `logstream`, `metricstream`, `tracestream`, `k8s-events` |
| `@checkstack/tips-backend-api` | `tourChapterExtensionPoint` | every plugin that contributes a tour chapter |
| `@checkstack/triage-backend-api` | the issue-source, scope, system-directory, responder, task, timeline, wall-view and coverage-gap extension points, the change notifier and gate helpers | every plugin that contributes to triage |
| `@checkstack/usage-reporting-backend-api` | `usageMetricsExtensionPoint` | `ai`, `auth`, `automation`, `catalog`, `dashboards`, `healthcheck`, `incident`, `status-page` |
| `@checkstack/voice-backend-api` | the voice provider, speech library, TTS and speech-to-text engine, flow-node and call-conversation extension points, the audio helpers | `ai` and the `speech-*` engine plugins |

```ts
// anomaly-backend: contributes to two other domain plugins, imports neither backend
import { systemHubExtensionPoint } from "@checkstack/catalog-backend-api";
import { healthCheckHooks } from "@checkstack/healthcheck-backend-api";
```

A contract package is implementation-free. It depends only on `@checkstack/backend-api`, `@checkstack/common`, its owner's `*-common` (and platform `*-common` packages for types its interfaces name, such as `signal-common` or `triage-common`) and `zod`, and never on a `*-backend` or `*-frontend`. When a contract type would need an implementation type (a service class, a database schema), declare an interface in the contract package and let the owner implement it. A new contract package needs a stem in `DOMAIN_PLUGINS` (the stem of its plugin), a `minor` changeset and `bun run typecheck:references:generate`; `bun run create <name> --with-backend-api` scaffolds one.

Plugins outside the monorepo follow the same rule, classified by package suffix and scope instead of the lists: `checkstack-scripts doctor` fails a third-party `*-backend` that depends on any other plugin's `*-backend` (a first-party platform backend excepted) and a `*-backend-api` that depends on any `*-backend`. See [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/).

## Invert with an extension point

The platform defines the contract (an extension point, a registry or a slot, plus any shared schemas in its own `-common`). The owning domain plugin supplies the implementation. Registration is buffered, so load order does not matter.

```ts
// platform-backend: define the point and a buffered registry
export const fooExtensionPoint =
  createExtensionPoint<FooRegistry>({ plugin: pluginMetadata, id: "foo" });

// domain-backend: import the PLATFORM and contribute
env.getExtensionPoint(fooExtensionPoint).registerFoo(impl);
```

For the frontend the same shape is a slot: the platform owns the slot, the domain plugin fills it. Domain data a platform surface needs is supplied by the domain plugin into a platform-owned slot, never fetched by the platform from the domain.

Contracts introduced by removing platform to domain imports:

| Extension point | Owner | Contributed by | Replaces |
| --- | --- | --- | --- |
| `satelliteCheckBridgeExtensionPoint` | `satellite-backend` | `healthcheck-backend` | Satellite reading assignments, ingesting results and resolving config secrets through health-check packages |
| `automationHealthStateExtensionPoint` | `automation-backend` | `healthcheck-backend` | Sensing layer calling the health-check RPC for live state |
| `aiSystemScopeExtensionPoint` | `ai-backend` | `catalog-backend` | System-scoped memories reading the catalog access rules |
| `CatalogBrowseDataBoundarySlot` | `catalog-common` | `catalog-frontend` | Notification frontend building catalog subscription keys |
| `SystemTabsSlot` | `catalog-common` | `catalog-frontend` | Automation frontend contributing the Automations tab |

## The guard

`bun run check:dependency-direction` reads every `package.json` under `core/` and `plugins/` and fails when a platform package lists a domain package in `dependencies`, `devDependencies` or `peerDependencies`, when a domain `*-frontend` lists another domain `*-frontend`, when a domain `*-backend` lists another domain `*-backend`, or when a `*-backend-api` contract package lists any `*-backend` or `*-frontend`. The two lists live in `core/scripts/src/doctor/dependency-direction.logic.ts`, the one implementation shared by the guard, the ESLint rules and `doctor`. The check runs in the PR workflow next to the other architecture guards.

The package graph is not the whole story: many packages have a privileged entry point, `/host`, for what only the platform uses (`@checkstack/backend-api/host` holds the host wiring and the `hostServices`). Only platform packages and the host import it. `scripts/host-imports.test.ts` fails when a domain package or a `plugins/*` package does. `scripts/public-surface.test.ts` is the other half: it fails when the public entry of a package exports a name that only the platform uses, or nobody. Move such a name to `/host`, delete it, or, when a plugin author needs it, mark its declaration with `@public <reason>`. `scripts/backend-api-surface.test.ts` pins that `@checkstack/backend-api` re-exports no zod symbol.

The same lists drive the ESLint rules `checkstack/no-cross-domain-frontend-imports` and `checkstack/no-cross-domain-backend-imports` (one shared implementation), which flag an import (static, type-only, re-export or dynamic) of another domain frontend or backend while you edit. The rule is the editor feedback; the guard is the CI backstop for `package.json`.

```bash
bun run check:dependency-direction
```

```text
Dependency direction: 1 platform -> domain import(s):
  - @checkstack/ai-backend -> @checkstack/catalog-common

A platform package must never depend on a domain package. Invert it: define an
extension point / slot in the platform package and let the domain plugin fill it.
```

```text
Domain frontend isolation: 1 domain frontend -> domain frontend dependency(ies):
  - @checkstack/anomaly-frontend -> @checkstack/healthcheck-frontend

A domain plugin's *-frontend must not depend on another domain plugin's *-frontend.
Move what it needs into the owning plugin's *-common (a slot definition, a pure
helper, a hook over its contract), or have the other plugin fill a slot the first
one renders. See .claude/rules/dependencies.md.
```

```text
Domain backend isolation: 1 domain backend -> domain backend dependency(ies):
  - @checkstack/slo-backend -> @checkstack/catalog-backend

A domain plugin's *-backend must not depend on another domain plugin's *-backend.
Move what it needs (an extension point, a hook, a contributor interface, an entity
kind id) into the owner's *-backend-api contract package and depend on that. See
.claude/rules/dependencies.md.
```

> [!NOTE]
> There is no allowlist. A violation is a design error to fix by inversion, not to suppress. Add a plugin to the platform or domain list when you create one, and run `bun run typecheck:references:generate` after changing any workspace dependency.

The app shell (`core/frontend`) is the composition root: it wires every frontend plugin together and may import both layers. Importing the triage platform package for Home preferences is within the rules.

## Resource deletion

Plugins reference each other's resources by bare id (there is no foreign key across plugin schemas), so a deletion must reach every plugin that stored the id. The owner emits one generic, typed hook, `coreHooks.resourceDeleted` (`core.resource.deleted`), with the payload `{ resourceType, ids }`: `resourceType` is the owner's qualified resource type (`catalog.system`, `catalog.group`, `catalog.environment`) and `ids` the deleted ids. Delivery is durable and cluster-wide, so subscribe in `work-queue` mode; `onHook` unsubscribes it when your plugin is uninstalled.

```ts
// A platform plugin: removes rows for the deleted ids, names no owner.
onHook({
  hook: coreHooks.resourceDeleted,
  listener: async ({ ids }) => {
    for (const id of ids) await removeRowsOf({ id });
  },
  options: { mode: "work-queue", workerGroup: "my-plugin-resource-deleted", staleAfterSeconds: "never" },
});

// A domain plugin: filters on the owner's exported type constant.
onHook({
  hook: coreHooks.resourceDeleted,
  listener: async ({ resourceType, ids }) => {
    if (resourceType !== catalogResourceTypes.environment) return;
    for (const id of ids) await clearEnvironment({ environmentId: id });
  },
  options: { mode: "work-queue", workerGroup: "my-plugin-environment-deleted", staleAfterSeconds: "never" },
});
```

An owner that wants other plugins to clean up calls `emitResourceLifecycle({ emitHook, event: "deleted", resourceType, ids })` from `@checkstack/backend-api` from EVERY deletion path, after the delete committed (it also announces `created` and `updated`; see [Catalog, dependency, dashboard and embed hooks](/checkstack/developer-guide/backend/catalog-resource-hooks/)).

## Guards that keep the direction

Beyond `check:dependency-direction` (manifests), these tests run in `bun run test`:

| Test | What it fails on |
|------|------------------|
| `scripts/platform-source-imports.test.ts` | A platform, shell or foundation source that imports a domain package in any form (static, dynamic, `require`, `import.meta.glob`) or a relative path that leaves its package |
| `scripts/platform-no-plugin-id-literals.test.ts` | A platform or foundation source (including `core/frontend`, `core/backend` and `core/ui`) that writes a qualified id of a domain plugin as a string literal; the ids are derived from the plugin metadata, never listed |
| `scripts/extension-point-contract.test.ts` | An extension point without the object form, a description and `since`, whose id is not qualified by its owning plugin, or whose id is not unique |
| `scripts/closed-union-registry-ids.test.ts` | A `z.enum` or string union that lists registered ids or plugin ids, closing what a registry must keep open |
| `scripts/registries-unregister-on-uninstall.test.ts` | An owned registry without a test in its package proving that uninstalling the plugin removes its contributions |

Each allow-list entry in these tests carries the reason the occurrence is not coupling, and a stale entry fails the test.

