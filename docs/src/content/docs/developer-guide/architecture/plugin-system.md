---
title: "Plugin system architecture"
description: "How plugins load and talk to each other: runtime registration, the backend and frontend lifecycles, dependency direction, database isolation and communication."
---

Checkstack is built as a thin host that loads plugins. Almost everything a user sees (the catalog, health checks, incidents, the notification channels, the AI assistant) is a plugin that registers itself against interfaces the host and other plugins define. This page explains the model: how plugins are installed and loaded, what runs in which order, how they depend on each other, and how they communicate. For the registration API itself, see [Backend plugin development](/checkstack/developer-guide/backend/plugins/) and [Frontend plugin development](/checkstack/developer-guide/frontend/plugins/).

## Core principles

### Runtime registration

Plugins are registered at runtime, not compiled into the host. This lets operators install a plugin without rebuilding the platform, and lets a plugin appear in connected browsers without a refresh. The platform supports these install sources, each a variant of the `PluginSource` union with its own `PluginInstaller`:

| Source | Use case |
|--------|----------|
| `npm` | A public or private npm registry (configurable per source) |
| `tarball` | An uploaded `.tgz` |
| `github` | A GitHub release asset (a `.tgz` packed by `plugin-pack`), including GitHub Enterprise |
| `catalog` | A curated marketplace. Reserved: installing from it returns an explicit "not available yet" error. |

Plugin tarballs (single package or bundle) are persisted in `plugin_artifacts` (Postgres `bytea`). A freshly started replica recovers every runtime-installed plugin from this table at boot, so no re-fetch from the original source is needed. Plugins inside this repository are discovered from the filesystem instead.

Before a runtime-installed plugin is fetched, imported, registered or migrated, the host checks the host range it declares (`checkstack.engines`) against the platform release, at install and again on every boot. See [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/).

### Inversion of control

Plugins do not start themselves. A backend plugin is a `createBackendPlugin({ metadata, register })` and a frontend plugin a `createFrontendPlugin({ metadata, ... })`; the host calls their registration, never the other way round. Registration only declares what the plugin provides and needs, which is what lets the host order plugins and detect problems before anything runs.

### Secure service-to-service communication

Calls between plugins go through the platform's RPC layer, authenticated as a service. Service tokens are signed JWTs (RS256, keys from the platform key store) and are verified by the receiving side, so the same model holds when plugins run in separate pods. Internal tokens carry the `checkstack:internal` issuer and never an audience: the verifier rejects any token that names an audience or a foreign issuer, so a token minted for something else (an OAuth access token, an ID token) can never act as a service or user principal. See [Backend service-to-service communication](/checkstack/developer-guide/backend/services/).

### Modular structure

Each plugin is a set of npm packages (`-common`, `-backend`, `-frontend`) or one single package with all three parts. Common packages carry the contract and are shared by both sides. See [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/) for what lives in `core/` and in `plugins/` and for the package types.

## Package types and dependency rules

Every package declares `checkstack.type`: `common`, `backend`, `frontend`, `plugin` (one package with all three parts) or `tooling` (libraries that are not installable plugins, such as `backend-api`, `frontend-api`, `ui` and the test utilities). The package-type boundary is enforced by the `checkstack/enforce-architecture-deps` ESLint rule (`bun run lint`):

- Common packages import common packages only (plus `@checkstack/frontend-api` for slot and route definitions).
- Frontend packages import frontend and common packages.
- Backend packages import backend and common packages.

See [Dependency linter](/checkstack/developer-guide/tooling/dependency-linter/).

## Dependency direction and extension points

The package-type rule is one axis. The other is how general a package is, and dependencies flow one way only: from the specific to the general. There are three layers, most general at the bottom:

1. **Foundation**: `@checkstack/common`, `backend-api`, `frontend-api`, `@checkstack/ui` and the shared `*-api` and `*-utils` helpers.
2. **Platform plugins**: the cross-cutting mechanisms other plugins plug into, such as `auth-*`, `automation-*`, `ai-*`, `integration-*`, `command-*` and `status-page-*`. They own the extension points.
3. **Domain plugins** (most specific): the concrete features, such as `catalog-*`, `healthcheck-*`, `incident-*`, `slo-*` and everything under `plugins/`.

A package may depend on its own layer and any layer below it, never a layer above it.

```mermaid
flowchart TD
    Host(["Thin host · core<br/>loads every plugin at runtime"])

    subgraph domain ["Domain plugins (most specific)"]
      Dom["catalog-* · healthcheck-* · incident-* · slo-* ..."]
    end
    subgraph platform ["Platform plugins"]
      Plat["auth-* · automation-* · status-page-*<br/>(own the extension points)"]
    end
    subgraph foundation ["Foundation (most general)"]
      Found["common · backend-api · frontend-api · ui"]
    end

    Host -. loads .-> domain
    Host -. loads .-> platform

    Dom -->|"depends on"| Plat
    Plat -->|"depends on"| Found
    Dom -->|"depends on"| Found

    Plat -->|"1 · DEFINES extension point"| EP[["e.g. statusWidgetTypeExtensionPoint"]]
    Dom -->|"2 · CONTRIBUTES implementation"| EP
```

When a platform package needs domain data or behavior, it does not reach up into the domain plugin. The platform defines an extension point and the owning domain plugin contributes the implementation. The domain plugin imports the platform and the platform stays ignorant of the domain; registration is buffered behind the extension point, so load order does not matter. `statusWidgetTypeExtensionPoint` is a worked example: health checks, incidents and maintenance contribute their status-page widgets, so `status-page-backend` depends only on `backend-api`, `common` and its own `status-page-common`. `bun run check:dependency-direction` enforces the rule; see [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/).

### The same rule in the frontend

Platform frontends follow the same direction, with two patterns:

- **The platform needs domain data.** The platform's `*-common` defines a slot and the domain frontend contributes a loader. The status-page builder reads its system, group and environment pickers from `StatusPageScopeSourceSlot`, and the catalog contributes them.
- **The platform has UI for a domain page.** The platform exports a generic building block and the domain frontend mounts it in its own slot. The catalog mounts auth's `ScopeToTeamAction` and `ResourceManagedBy` into its system slots, and the platform never imports `catalog-common` to fill them.

```tsx
// catalog-frontend: supply data to a platform-owned slot
ext.metadata(StatusPageScopeSourceSlot, {
  id: "status-page-scope-source", // becomes "catalog.status-page-scope-source"
  metadata: { loadScopeOptions: loadCatalogStatusPageScope },
}),
```

Every extension point and slot, with its owner and a usage example, is in the generated [extension catalog](/checkstack/developer-guide/reference/extension-catalog/). The task-oriented index is [How to contribute to each extension point](/checkstack/developer-guide/reference/how-to-contribute/).

## Plugin lifecycle

### Backend

The host loads every plugin and calls `register()` first, so it knows each plugin's dependencies before anything initializes. Migrations then run for all plugins in dependency order, before any `init`. Runtime-installed plugins never resolve a [host service](/checkstack/developer-guide/backend/services/#host-services): the privileged `hostServices` are for the platform plugins that ship with the host. Cross-plugin calls wait until every plugin has initialized.

```mermaid
graph TD
    A[Sync plugins to the database] --> B{Installed plugin: host range ok?}
    B -- no --> X[Leave out the plugin and its dependents]
    B -- yes --> C[Load plugin modules]
    C --> D["register(env): declare only"]
    D --> E[Sort plugins by dependency]
    E --> F[Run migrations, all plugins in order]
    F --> G["init: build services, rpc.registerRouter"]
    G --> H[Check every contract]
    H --> I["afterPluginsReady: cross-plugin RPC, hooks"]
    I --> J[pluginsReady hook]
    J --> K[Plugins active]
```

| Phase | Runs | Use it for |
|-------|------|------------|
| Host range check | Before a runtime plugin is fetched, imported or migrated | Refusing a plugin built for another Checkstack release |
| `register(env)` | Once per plugin, before any init; may be `async` (the loader awaits it) | Declaring `registerInit`, resources, capabilities, services, extension points, cleanups and readiness probes. Never call another plugin here. |
| Migrations | After every plugin registered, in dependency order | Applying the plugin's append-only Drizzle migrations |
| `init` | In dependency order | Building services, `rpc.registerRouter`, `registerSettings`, `registerJob`, contributing to extension points |
| `afterPluginsReady` | After every plugin's `init` | Cross-plugin RPC through `clients`, `onHook`, `emitHook` |
| `pluginsReady` hook | After every `afterPluginsReady` | Instance-local work that needs the whole platform up |

An installed plugin that fails in any phase is left out: what it registered is removed, the plugins that need it are left out too, and the Plugins page shows the reason. Only a plugin that ships with the platform stops the start. The same code runs these phases for a plugin that is installed while the platform runs, and `createTestPlugin` gives `register` the same environment and applies the same checks. [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/) lists all of them. See [Backend plugin development](/checkstack/developer-guide/backend/plugins/#what-runs-when) for the registration API and [Plugin boot-time hook policy](/checkstack/developer-guide/backend/plugin-hook-policy/) for how failures during boot are handled.

### Frontend

The host loads each frontend plugin (compiled in for monorepo plugins, as a Module Federation remote for runtime-installed ones) and registers its fields with the plugin registry. Everything is derived from what the plugin declared: there is no separate navigation registration.

```mermaid
graph TD
    A[Plugin discovery] --> B[Load plugin module or federation remote]
    B --> C[Register with the plugin registry]
    C --> D["Routes: ia placement + gate"]
    C --> E[Extensions into slots]
    C --> F[Settings pages and sections]
    C --> G[Mentions, tour, APIs]
    D --> H["Sidebar, breadcrumbs and palette derive from ia and gate"]
    E --> I[Plugin active]
    F --> I
    G --> I
    H --> I
```

A plugin installed or removed while the app is open is loaded or unloaded through the `PLUGIN_INSTALLED` and `PLUGIN_DEREGISTERED` signals; see [Frontend plugin development](/checkstack/developer-guide/frontend/plugins/#dynamic-loading).

### Uninstalling a runtime plugin

Uninstall runs in two steps. First the `plugins` rows are removed and every instance tears the plugin down in memory: cleanup handlers (last registered first), hook subscriptions, jobs and workers, routers and contracts, HTTP handlers, services, collectors, strategies, access rules, capabilities, extension points and settings. Then the originator alone deletes shared data: the `plugin_<id>` schema and `plugin_configs` rows (only when the user chose to delete data) and the artifacts. A schema that belongs to a built-in plugin or to another installed package is never dropped.

### How instances agree

The `plugins` table says what should run. Each instance compares it with what it does run: when a change is announced, and every 30 seconds in any case. It then loads, replaces or removes plugins to match, and writes the result per plugin to `plugin_instance_states`. A missed message or a restart in the middle of an upgrade therefore corrects itself, and the Plugins page can say "Not running (1 of 3 instances)" with the reason. One change runs at a time across all instances, under a database lock.

Each instance also removes the plugin's files from its runtime directory. Every install unpacks into its own store directory (`runtime_plugins/.store/<name>-<id>/`), and `runtime_plugins/node_modules/<package>` is a link into it. The backend imports a runtime plugin through the link's real path, so a plugin reinstalled at another version loads its new code in the running process, including its own dependencies, without a restart. Store directories no link points to are deleted. The runtime directory is `CHECKSTACK_RUNTIME_PLUGINS_DIR` (default `runtime_plugins/` under the backend's working directory); `bun run dev` keeps it outside the checkout.

The request starts from the npm package name, but everything the plugin registered is keyed by its `metadata.pluginId`. The platform records that id on the `plugins` row (`metadata_plugin_id`) when it loads the backend part and resolves it before the teardown, so a plugin whose package is `@acme/widget-backend` and whose id is `widget` is torn down and deleted as `widget`. A `common` or `frontend` package of a bundle has no id and registers nothing in-process. The `pluginDeregistering` and `pluginDeregistered` hooks carry both `packageName` and `metadataPluginId`; see [Package name versus plugin id](/checkstack/developer-guide/backend/plugins/#package-name-versus-plugin-id).

## Database isolation

Each backend plugin gets its own isolated PostgreSQL schema named `plugin_<pluginId>`:

```text
Database: checkstack
├── Schema: public (core only)
├── Schema: plugin_catalog
├── Schema: plugin_auth
└── Schema: plugin_healthcheck
```

- **No table name conflicts.** Plugins never share a namespace.
- **Independent, append-only migrations.** Each plugin owns its `drizzle/` folder, applied before its `init`.
- **No cross-plugin reads.** The plugin-scoped `database` blocks the relational query API that would bypass the isolation; a plugin reads another plugin's data through its RPC API.

See [Drizzle schema isolation](/checkstack/developer-guide/backend/drizzle-schema/).

## Configuration and versioned data

Stored configuration is versioned so a schema can evolve without breaking saved data. The `Versioned<T>` class from `@checkstack/common` (re-exported by `@checkstack/backend-api`) pairs a Zod schema with a chain of migrations, and a stored value is a `VersionedRecord`:

```ts
interface VersionedRecord<T = unknown> {
  version: number;
  data: T;
  migratedAt?: Date;
  originalVersion?: number;
}
```

A plugin's own settings use `defineSettings`, and strategy and extension-point configuration uses `ConfigService`. See [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/) and [Plugin settings](/checkstack/developer-guide/backend/settings/).

## Communication patterns

### Frontend to backend

```mermaid
sequenceDiagram
    participant F as Frontend plugin
    participant R as Backend router
    participant B as Backend plugin

    F->>R: oRPC call through usePluginClient
    R->>R: Authenticate (session or token)
    R->>R: Check access rules and instanceAccess
    R->>B: Route to the plugin's handler
    B->>R: Typed response
    R->>F: JSON response
```

The call is a typed oRPC procedure from the plugin's contract; authentication and authorization are applied by the middleware `implementContract` installs, so a handler never re-checks the rules its contract declares.

### Backend to backend

A plugin calls another through a typed client declared under `clients` in `registerInit`, or one built from `coreServices.rpcClient`. The call is an HTTP request to the other plugin's API carrying a signed service token, so it works unchanged when the two run in different pods.

```mermaid
sequenceDiagram
    participant P1 as Plugin A
    participant P2 as Plugin B

    P1->>P2: Typed client call with a signed service token
    P2->>P2: Verify the token, check service scope
    P2->>P1: Response
```

### Hooks and signals

Plugins also communicate through typed events. Hooks (`defineHook`, `onHook`, `emitHook`) are the backend event bus, delivered to every instance, to one instance with retries, or in memory; signals push realtime updates from the backend to browsers over a WebSocket. See [Hooks and events](/checkstack/developer-guide/backend/plugins/#hooks-and-events) and [Signals](/checkstack/developer-guide/backend/signals/).

### Plugin-registered WebSockets

A plugin registers a WebSocket endpoint through the WebSocket route registry. Routes are namespaced by plugin id automatically, so plugins never collide and never pass their own id:

```ts
// In satellite-backend:
wsRegistry.register("/", wsHandler);
// Available at /api/ws/satellite

wsRegistry.register("/events", eventsHandler);
// Available at /api/ws/<pluginId>/events
```

A handler implements `onConnection(ws)` and returns per-connection `onMessage` and `onClose` callbacks. The satellite transport is the canonical example; see [Satellites architecture](/checkstack/developer-guide/architecture/satellite/). The signal WebSocket (`/api/signals/ws`) uses Bun's native pub/sub and is handled separately from the registry.

## Access control

Access is declared once in a `*-common` package and enforced by the backend and mirrored by the frontend from the same definition.

```ts
// In incident-common: one noun, rules per level, the team-grant type
export const incidentResource = defineResource(pluginMetadata, "incident", {
  label: "Incident",
  levels: {
    read: { description: "View incidents" },
    manage: { description: "Manage incidents" },
  },
});

// In the contract: each procedure names its rule and instanceAccess mode
//   access: [incidentAccess.manage], instanceAccess: { by: "id", param: "id" }

// In incident-backend
env.registerResource({ resource: incidentResource });

// In incident-frontend: one gate for the route, the sidebar entry and the palette
gate: { procedure: incidentContract.updateIncident },
```

Rule ids are prefixed with the plugin id, and roles reach rules through capabilities. A team grant on a resource can authorize a user who holds no global rule, which is why frontend gates name the contract procedure instead of a rule. See [Backend plugin development](/checkstack/developer-guide/backend/plugins/#access-resources-rules-and-capabilities), [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/) and [Teams and resource-level access control](/checkstack/developer-guide/backend/teams/).

## Technology stack

### Backend

- **Runtime:** Bun
- **HTTP:** Hono, with oRPC for the typed API
- **Database:** PostgreSQL with Drizzle ORM
- **Validation:** Zod
- **Testing:** Bun test runner

### Frontend

- **Framework:** React
- **Routing:** React Router
- **UI:** `@checkstack/ui` (Tailwind CSS)
- **Build:** Vite, with Module Federation for runtime plugins
- **Testing:** Bun with Testing Library, and Playwright for end-to-end tests

## Deployment

### Single instance

All plugins run in one process:

```bash
bun run dev
```

### Scaling out

Run several identical pods against one database. Plugins are not split into separate services by a flag; state and work are shared through Postgres, the queue and the cache. Every piece of state must read the same on every pod. See [Parallel instances](/checkstack/developer-guide/architecture/parallel-instances/).

## Next steps

- [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/)
- [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/)
- [Backend plugin development](/checkstack/developer-guide/backend/plugins/)
- [Frontend plugin development](/checkstack/developer-guide/frontend/plugins/)
- [Common plugin guidelines](/checkstack/developer-guide/common/plugins/)
- [Extension catalog](/checkstack/developer-guide/reference/extension-catalog/)
- [Testing: backend utilities](/checkstack/developer-guide/testing/backend-utilities/), [frontend testing](/checkstack/developer-guide/testing/frontend-testing/) and the [integration lane](/checkstack/developer-guide/testing/integration-lane/)
- [Contributing](/checkstack/developer-guide/getting-started/contributing/)
