---
title: "Dependency direction"
description: "Platform packages never import domain packages. How to invert a wrong dependency with an extension point, and the CI guard that enforces it."
---

Dependencies in the monorepo flow one way only: from the specific to the general. A platform package (the cross-cutting mechanism other plugins plug into) must never import a domain package (a concrete capability such as the catalog or health checks). If you feel the urge to add such an import, invert it.

## The layers

| Layer | Examples | May depend on |
| --- | --- | --- |
| Foundation | `common`, `backend-api`, `frontend-api`, `ui` | Foundation |
| Platform | `auth`, `automation`, `ai`, `integration`, `command`, `status-page`, `triage`, `satellite`, `notification`, `gitops`, `secrets`, `script-packages`, `telemetry`, `usage-reporting`, `problems` | Platform, foundation |
| Domain | `catalog`, `healthcheck`, `incident`, `maintenance`, `slo`, `anomaly`, `dependency`, `logstream`, `metricstream`, `tracestream`, `announcement`, `dashboards` | Domain, platform, foundation |

`dashboards` is classified as domain for now: it owns generic widget extension points, but per-system dashboards, system pickers and the system hub tab bind it to catalog. It moves to the platform list once those edges are inverted.

The rule covers all three flavours of a plugin (`-common`, `-backend`, `-frontend`). A platform `-common` package importing a domain `-common` "just for a type" is the same error. The bare `@checkstack/satellite` package is the satellite agent, which runs checks and legitimately depends on the strategies it executes, so it is not part of the platform layer.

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

`bun run check:dependency-direction` reads every `package.json` under `core/` and `plugins/` and fails when a platform package lists a domain package in `dependencies`, `devDependencies` or `peerDependencies`. The two lists live in `scripts/check-dependency-direction.logic.ts`. The check runs in the PR workflow next to the other architecture guards.

```bash
bun run check:dependency-direction
```

```text
Dependency direction: 1 platform -> domain import(s):
  - @checkstack/ai-backend -> @checkstack/catalog-common

A platform package must never depend on a domain package. Invert it: define an
extension point / slot in the platform package and let the domain plugin fill it.
```

> [!NOTE]
> There is no allowlist. A violation is a design error to fix by inversion, not to suppress. Add a plugin to the platform or domain list when you create one, and run `bun run typecheck:references:generate` after changing any workspace dependency.

The app shell (`core/frontend`) is the composition root: it wires every frontend plugin together and may import both layers. Importing the triage platform package for Home preferences is within the rules.
