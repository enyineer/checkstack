---
title: "Dependency direction"
description: "Platform packages never import domain packages, and domain frontends and backends never import each other. Contract packages, how to invert a wrong dependency, and the guards."
---

Dependencies in the monorepo flow one way only: from the specific to the general. A platform package (the cross-cutting mechanism other plugins plug into) must never import a domain package (a concrete capability such as the catalog or health checks). If you feel the urge to add such an import, invert it.

## The layers

| Layer | Examples | May depend on |
| --- | --- | --- |
| Foundation | `common`, `backend-api`, `frontend-api`, `ui` | Foundation |
| Platform | `auth`, `automation`, `ai`, `integration`, `command`, `status-page`, `triage`, `satellite`, `notification`, `gitops`, `secrets`, `script-packages`, `telemetry`, `usage-reporting`, `problems`, `embed`, and the shell and infrastructure plugins `about`, `api-docs`, `cache`, `navigation`, `pluginmanager`, `queue`, `settings`, `signal`, `theme`, `tips`, `test-utils` | Platform, foundation |
| Domain | `catalog`, `healthcheck`, `incident`, `maintenance`, `slo`, `anomaly`, `dependency`, `logstream`, `metricstream`, `tracestream`, `announcement`, `dashboards`, `dashboard`, `k8s-events`, and every package under `plugins/` | Domain, platform, foundation |

`dashboards` is a domain feature: per-system dashboards, system pickers and the system hub tab bind it to catalog. The widget extension points it owns are filled by peer domain plugins, which is a same-layer dependency.

Every `core/<name>-(common|backend|frontend)` plugin is in exactly one list; the check fails on an unclassified one, so a new core plugin must pick its layer. Tests count too: a platform package's tests use a local fixture plugin (for example `core/tips-frontend/src/testing/`), never a real domain package.

The rule covers all three flavours of a plugin (`-common`, `-backend`, `-frontend`). A platform `-common` package importing a domain `-common` "just for a type" is the same error. The bare `@checkstack/satellite` package is the satellite agent, which runs checks and legitimately depends on the strategies it executes, so it is not part of the platform layer.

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
| `@checkstack/catalog-backend-api` | `systemHubExtensionPoint`, `systemHubChangeHook`, `SystemHubContributor` and the other system hub types, `situationRelay`, `withSystemSituationRelay`, `catalogHooks`, `CATALOG_SYSTEM_ENTITY_KIND`, `CATALOG_GROUP_ENTITY_KIND` | `healthcheck`, `slo`, `anomaly`, `dependency`, `incident`, `maintenance`, `logstream`, `metricstream`, `tracestream`, `dashboards` |
| `@checkstack/healthcheck-backend-api` | `healthCheckHooks`, `HEALTH_ENTITY_KIND`, `classifyHealthChange`, `HealthChangeClassification`, the health entity id helpers | `slo`, `anomaly`, `dependency` |
| `@checkstack/dashboards-backend-api` | `dashboardBlockExtensionPoint`, the block types, `DashboardSnapshotReader`, `DashboardWidgetSnapshotReader` and their read args and results | `healthcheck`, `slo`, `metricstream`, `logstream`, `tracestream`, `maintenance`, `announcement` |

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
  createExtensionPoint<FooRegistry>("platform.foo");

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
