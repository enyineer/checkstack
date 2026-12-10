---
title: "Backend Plugin Development Guide"
description: "Scaffold a backend plugin: oRPC contract implementation, Drizzle schemas, Zod validation, and end-to-end type safety."
---

## Overview

Backend plugins provide type-safe RPC APIs, business logic, database schemas, and integration with external services. They are built using **oRPC** for contract implementation, **Drizzle** for database access, and **Zod** for validation.

The backend implements contracts defined in `-common` packages, ensuring end-to-end type safety from database to frontend.

## Quick Start

### 1. Scaffold Plugin with CLI

The fastest way to create a backend plugin is using the CLI scaffolding tool:

```bash
# Whole plugin (common + backend + frontend), no prompts
bun run create myfeature --kind full --location plugins --yes

# Only the backend package
bun run create myfeature --kind backend --location plugins --yes
```

Run `bun run create` without flags to be prompted for the kind, location, name and description. The command also writes one root changeset and refreshes the TypeScript references.

This will create a complete plugin structure with:
- ✅ Package configuration with all required dependencies
- ✅ TypeScript configuration
- ✅ Drizzle database schema template
- ✅ oRPC router with access middleware
- ✅ Service layer with CRUD operations
- ✅ Plugin registration
- ✅ Initial changeset for version management

**Generated structure:**
```text
plugins/myfeature-backend/
├── .changeset/
│   └── initial.md              # Version changeset
├── package.json                # Dependencies
├── tsconfig.json               # TypeScript config
├── README.md                   # Documentation
└── src/
    ├── index.ts                # Plugin entry point
    ├── router.ts               # oRPC router implementation
    ├── service.ts              # Business logic layer
    └── schema.ts               # Drizzle database schema
```

### 2. Install Dependencies

```bash
cd plugins/myfeature-backend
bun install
```

### 3. Customize Your Plugin

The generated plugin is a fully functional example. Customize it for your domain:

#### Update Database Schema

**src/schema.ts:**

```typescript
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const myItems = pgTable("items", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
```

#### Generate Migration

After modifying the schema:

```bash
bun run generate
```

This creates the next migration in the `drizzle/` directory.

### 4. Implement Business Logic

The generated service layer provides a starting point. Extend it with your domain logic:

**src/service.ts:**

```typescript
export class MyFeatureService {
  constructor(private readonly database: Database) {}

  async getItems() {
    return await this.database.select().from(myItems);
  }

  async createItem(data: CreateMyItem) {
    // Add custom validation or business logic
    const [item] = await this.database
      .insert(myItems)
      .values({
        name: data.name,
        description: data.description ?? null,
      })
      .returning();

    return item;
  }

  // Add your custom methods here
}
```

### 5. Update Router Procedures

The router implements the contract from your common package using the contract-based approach:

**src/router.ts:**

```typescript
import { implementContract } from "@checkstack/backend-api";
import { myFeatureContract } from "@checkstack/myfeature-common";

/**
 * Create the router using contract-based implementation.
 * `implementContract` returns the oRPC builder with correlation and auth
 * middleware already applied, so auth and access rules are always enforced
 * from the contract's meta.userType and meta.access.
 */
const os = implementContract(myFeatureContract);

export function createMyFeatureRouter({ database }: { database: Database }) {
  const service = new MyFeatureService(database);

  return os.router({
    // Handler names must match the contract procedure names
    getItems: os.getItems.handler(async () => {
      return await service.getItems();
    }),

    createItem: os.createItem.handler(async ({ input }) => {
      return await service.createItem(input);
    }),

    // Add more handlers matching your contract
  });
}
```

### 6. Verify and Test

```bash
# Type check
bun run typecheck

# Lint
bun run lint

# Run tests
bun test
```

That's it! Your backend plugin is ready to use.

> **Note:** Don't forget to also create the corresponding `-common` package to define your contract. See [Common Plugin Guidelines](/checkstack/developer-guide/common/plugins/) for details.

## Plugin Registration API

### `createBackendPlugin(config)`

Creates a backend plugin with the specified configuration.

**Parameters:**
- `metadata` (PluginMetadata): Plugin metadata object containing `pluginId`
- `register` (function): Registration function called by the core

### Registration Environment (`env`)

The `register` function receives an environment object with these methods:

#### `env.registerResource(resource, options?)`

Register a team-scopable resource declared with `defineResource` in the `*-common` package. One call registers its rules, its resolver and its inheritance edge.

##### Declaring a resource

```typescript
// incident-common/src/access.ts
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

// defineResource(pluginMetadata, noun, { label, labelPlural?, levels: { read, operate?, manage } })
// returns { type, rules, allRules }. `type` is "<pluginId>.<noun>" (a branded ResourceType).
export const incidentResource = defineResource(pluginMetadata, "incident", {
  label: "Incident",
  levels: {
    read: { description: "View incidents" },
    operate: { description: "Respond to incidents" },
    manage: { description: "Manage incidents" },
  },
});
export const incidentAccess = { incident: incidentResource.rules };
```

```typescript
// incident-backend/src/index.ts
import { catalogSystemResource } from "@checkstack/catalog-common";

register(env) {
  const registration = env.registerResource(incidentResource, {
    // The resource inherits team grants from its parent (kind: "operational" | "configuration").
    inherits: { parent: catalogSystemResource.type, kind: "operational" },
  });

  env.registerInit({
    deps: { logger: coreServices.logger },
    init: async ({ database }) => {
      const service = new IncidentService(database);
      // Resolver and link lookups need the database, so they are supplied in init.
      registration.provide({
        resolver: { resolveNames, search },
        links: { parentsOf: service.listSystemIdsByIncident, childrenOf: service.listIncidentIdsBySystems },
      });
      // When links change, tell the platform: registration.linksChanged();
    },
  });
}
```

`provide` may be called more than once (the parts merge). Declaring `inherits` without ever providing `links` fails the boot. The resolver's `readAccessRuleId` is derived from the read rule. Rules that belong to no resource are declared with `defineAccessRule(pluginMetadata, { resource, level, description })` and registered with `env.registerAccessRules([...])`; `flattenAccessRules(record)` collects every rule of a record of rules.

##### Access rule options

| Field | Type | Description |
|-------|------|-------------|
| `resource` | `string` | Noun of the rule; the id is `<resource>.<level>`, auto-prefixed with the plugin id |
| `level` | `"read" \| "operate" \| "manage"` | Access level |
| `description` | `string` | Human-readable description |
| `isPublic` | `boolean?` | Safe for the anonymous role (published surfaces only) |

##### Roles get access through capabilities

Plugins do not assign access rules to roles. A plugin declares **capabilities** (see [Capabilities](/checkstack/developer-guide/backend/capabilities/)) that claim its access rules, and registers them with `env.registerCapabilities(...)`. The built-in preset roles are computed from the capability registry, so a new `view` capability appears in Viewer without anyone editing a role.

There is no per-rule default flag. To make something visible to every new user, declare a `view` capability for it.

```typescript
// In your capabilities definition (the *-common package)
export const itemCapabilities = defineCapabilities(pluginMetadata, {
  viewItems: {
    title: "View items",
    description: "See items.",
    level: "view", // part of the Viewer preset
    rules: [itemAccess.item.read],
  },
  manageItems: {
    title: "Manage items",
    description: "Create, change and delete items.",
    level: "edit", // part of the Editor preset
    rules: [itemAccess.item.manage],
    requires: ["viewItems"],
  },
});
```

**System roles:**

| Role | Type | Description |
|------|------|-------------|
| `admin` | Preset | Wildcard access to every rule. Cannot be deleted or edited. |
| `editor`, `responder`, `viewer` | Preset | Cumulative by level (edit, operate, view). Computed live from the capabilities, read-only, cannot be deleted. |
| `anonymous` | System | Logged-out visitors. Holds only guest-safe (`publicSafe`) capabilities plus the public-rule mechanism. |

New users, admin-created users and first-time external logins get `viewer` (`DEFAULT_ROLE_ID` in `@checkstack/auth-common`).

> **See also:** For resource-level access control (restricting access to specific systems, health checks, etc.), see [Teams and Resource-Level Access Control](/checkstack/developer-guide/backend/teams/).

#### `env.registerInit(config)`

Register the plugin's initialization function.

**Config:**
- `schema`: Drizzle schema object (optional)
- `deps`: Dependencies to inject
- `init`: Async initialization function. May return a value; it reaches `afterPluginsReady` as `initResult`.
- `afterPluginsReady`: Async function called after all plugins initialized (optional)

```typescript
import { OtherApi } from "@checkstack/other-common";

env.registerInit({
  schema: mySchema,
  deps: {
    rpc: coreServices.rpc,
    logger: coreServices.logger,
    rpcClient: coreServices.rpcClient,
  },
  // Build services, register routers and contribute to extension points.
  // DO NOT make RPC calls to other plugins here
  init: async ({ database, rpc, logger }) => {
    const router = createMyRouter(database);
    rpc.registerRouter(router);  // No plugin ID needed - auto-detected from metadata

    // Contribute to another plugin's extension point. The handle is bound to
    // this plugin, so registrations take ONE argument. Calls made before the
    // owner is up are buffered and replayed in order.
    env.getExtensionPoint(someExtensionPoint).registerThing(myThing);

    // Whatever init returns is handed to afterPluginsReady, typed.
    return { router };
  },
  // Called after ALL plugins are initialized
  // Safe to make RPC calls and subscribe to hooks
  afterPluginsReady: async ({ database, rpcClient, onHook, emitHook, initResult }) => {
    // Call other plugins via RPC using their Api definition
    const otherClient = rpcClient.forPlugin(OtherApi);
    await otherClient.someMethod({ ... });
    
    // Subscribe to hooks
    onHook(coreHooks.someEvent, async (payload) => {
      // Handle event
    });
  },
});
```

#### What `register()` is for

`register(env)` only DECLARES what the loader must know before it can order and
start plugins: `registerInit` (its `deps` and `schema` decide the topological
order), `registerService` (which plugin provides a service reference),
`registerExtensionPoint` (the owner's side), and the access declarations
(`registerResource`, `registerCapabilities`, `registerAccessRules`). It runs
before anything is initialized.

Everything you CONTRIBUTE (actions, triggers, tools, widgets, kinds, search
providers, subscription specs) happens in `init`, through
`env.getExtensionPoint(ref)`. Calling `getExtensionPoint` inside `register()`
throws. Because the handle buffers calls until the owner registers, the order
in which plugins initialize does not matter.

An extension-point owner registers a factory that receives the contributing
plugin, so the owner never asks contributors to pass their own metadata:

```typescript
// owner, in register()
env.registerExtensionPoint(thingExtensionPoint, ({ plugin }) => ({
  registerThing: (thing) => registry.add({ thing, ownerPluginId: plugin.pluginId }),
}));
```

Contributions can arrive during other plugins' `init`, after the owner's own
`init` ran. An owner must therefore read its registry lazily (at use time or in
`afterPluginsReady`) and never snapshot it during `init`.

### Contributing readiness probes

Plugins that depend on external connectivity (queues, caches, external
APIs) should contribute a probe to the `/ready` endpoint via
`coreServices.readinessRegistry`. The platform's `/ready` probe will not
return 200 while any critical plugin probe is failing - this gates
orchestrators (k8s/docker-compose) from sending traffic to a backend
that isn't actually ready. See **Health & Readiness**
for the full API and probe contract.

## Translatable labels

User-facing names on definitions you register (strategies, actions, widgets, access resources, capabilities) take a `Text`: a plain string or a message ref from `defineMessages`. Backend code that renders one (a notification, an API response, an AI tool description) calls `resolveText`:

```ts
import { defineMessages, resolveText } from "@checkstack/common";

const messages = defineMessages(pluginMetadata, { widget: "Widget" });
const resource = defineResource(pluginMetadata, "widget", {
  label: messages.widget,
  levels: { read: { description: "View widgets" }, manage: { description: "Edit widgets" } },
});
resolveText(messages.widget); // "Widget" (English-only in 1.0)
```

See [Registries and extension points](/checkstack/developer-guide/backend/registries/) for the full list.

## Hooks and Events

The platform provides a distributed hook/event system for cross-plugin communication. Hooks are delivered via the queue system for reliable multi-instance support.

### Hook Modes

| Mode | Description | Use Case |
|------|-------------|----------|
| `broadcast` (default) | All instances receive and process | UI updates, config changes |
| `work-queue` | Only one instance processes (load-balanced) | DB writes, external API calls |
| `instance-local` | In-memory only, not distributed | Cleanup hooks, shutdown |

### Subscribing to Hooks

```typescript
afterPluginsReady: async ({ onHook }) => {
  // Broadcast mode (default) - all instances receive
  onHook(coreHooks.configUpdated, async ({ pluginId, key, value }) => {
    // Handle config change
  });

  // Work-queue mode - only one instance handles
  onHook(
    coreHooks.accessRulesRegistered,
    async ({ pluginId, accessRules }) => {
      // Sync to database
    },
    {
      mode: "work-queue",
      workerGroup: "access-rule-sync", // Namespaced automatically
      maxRetries: 5,
    }
  );

  // Instance-local mode - not distributed
  onHook(
    coreHooks.pluginDeregistering,
    async ({ pluginId, reason }) => {
      // Cleanup local resources
    },
    { mode: "instance-local" }
  );
}
```

### Emitting Hooks

```typescript
afterPluginsReady: async ({ emitHook }) => {
  // Regular emit (distributed via queue)
  await emitHook(coreHooks.configUpdated, {
    pluginId: "my-plugin",
    key: "apiKey",
    value: "new-value",
  });
}
```

### Event actor metadata

Every emitted hook carries envelope metadata describing the **actor** that
caused the event - a human `user`, an `application` (API client), a
`service` (backend-to-backend call), or the `system` (background /
unauthenticated). You do not set this yourself: the platform captures it
automatically from the request context when a hook is emitted from an RPC
handler, and defaults to the system actor for background emits.

Listeners receive it as an optional second argument:

```typescript
onHook(incidentHooks.incidentCreated, async (payload, meta) => {
  // meta?.actor -> { type: "user" | "application" | "service" | "system"; id; name? }
  logger.info(`Incident ${payload.incidentId} created by ${meta?.actor.type}`);
});
```

The actor is surfaced to automations as `trigger.actor`, so a trigger filter
can gate on it - for example, only react to incidents that were
auto-created by the system:

```text
{{ trigger.actor.type == "system" }}
{{ trigger.actor.type == "user" }}
{{ trigger.actor.id == "app-deploybot" }}
```

> [!NOTE]
> `trigger.actor` is available on **every** trigger (it is injected by the
> platform, not declared per trigger). Purely automatic events - cron,
> healthcheck, SLO, etc. - report `trigger.actor.type == "system"`.

### Differentiating triggers (`trigger.id`)

When an automation subscribes to several triggers, the run scope exposes the
**id of the trigger that fired** as `trigger.id` (and `context.trigger.id` in
scripts). The editor auto-assigns a unique id to every trigger (derived from
its event, e.g. `incident_created`), so two triggers on the *same* event are
still distinguishable:

```text
{{ trigger.id == "majors" }}          # template / filter
```

```typescript
// inline-script action - `id` and `event` are both literal-typed, so either
// can discriminate the union:
if (context.trigger.id === "majors") { /* … */ }
```

The full trigger contract available to templates and scripts is
`trigger.id`, `trigger.event`, `trigger.actor`, and `trigger.payload`.

### Core Hooks Reference

| Hook | Payload | Description |
|------|---------|-------------|
| `accessRulesRegistered` | `{ pluginId, accessRules }` | Plugin registered access rules |
| `configUpdated` | `{ pluginId, key, value }` | Configuration changed |
| `pluginInitialized` | `{ pluginId }` | Plugin completed init (Phase 2) |
| **Installation** | | |
| `pluginInstallationRequested` | `{ pluginId, pluginPath }` | Installation broadcast |
| `pluginInstalling` | `{ pluginId }` | **LOCAL**: Loading on THIS instance |
| `pluginInstalled` | `{ pluginId }` | Plugin fully loaded |
| **Deregistration** | | |
| `pluginDeregistrationRequested` | `{ pluginId, deleteSchema }` | Deregistration broadcast |
| `pluginDeregistering` | `{ pluginId, reason }` | **LOCAL**: Cleanup on THIS instance |
| `pluginDeregistered` | `{ pluginId }` | Plugin fully removed |
| **Lifecycle** | | |
| `platformShutdown` | `{ reason }` | Platform shutting down |

> [!NOTE]
> Two of the hooks above (`pluginInitialized`, `accessRulesRegistered`)
> are emitted from inside the plugin loader during boot. The platform
> applies a deliberate per-hook policy if a subscriber throws - see
> **[Plugin boot-time hook policy](/checkstack/developer-guide/backend/plugin-hook-policy/)** for the
> rules and the reasoning.

### Multi-Instance Installation Flow

When a plugin is installed at runtime in a multi-instance setup:

```mermaid
sequenceDiagram
    participant API as Instance A (API)
    participant FS as Shared Filesystem
    participant Q as Queue (Broadcast)
    participant B as Instance B

    API->>FS: 1. npm install plugin
    API->>API: 2. Set DB enabled=true
    API->>Q: 3. Emit pluginInstallationRequested (broadcast)
    Q-->>API: 4a. Receives broadcast
    Q-->>B: 4b. Receives broadcast
    
    par Each instance locally
        API->>API: 5a. emitLocal pluginInstalling
        API->>API: 6a. Load plugin into memory
        B->>B: 5b. emitLocal pluginInstalling
        B->>B: 6b. Load plugin into memory
    end
    
    API->>Q: 7. Emit pluginInstalled (work-queue)
    Note over Q: Only ONE instance handles DB sync
```

### Multi-Instance Deregistration Flow

When a plugin is deregistered in a multi-instance setup:

```mermaid
sequenceDiagram
    participant API as Instance A (API)
    participant Q as Queue (Broadcast)
    participant B as Instance B

    API->>API: 1. Set DB enabled=false
    API->>Q: 2. Emit pluginDeregistrationRequested (broadcast)
    Q-->>API: 3a. Receives broadcast
    Q-->>B: 3b. Receives broadcast
    
    par Each instance locally
        API->>API: 4a. emitLocal pluginDeregistering
        API->>API: 5a. Run cleanup handlers
        B->>B: 4b. emitLocal pluginDeregistering
        B->>B: 5b. Run cleanup handlers
    end
    
    API->>Q: 6. Emit pluginDeregistered (work-queue)
    Note over Q: Only ONE instance handles DB cleanup
```

### Registering Cleanup Handlers

Plugins can register cleanup logic that runs when deregistered:

```typescript
register: (env) => {
  // Register cleanup handler (runs LIFO on deregistration)
  env.registerCleanup(async () => {
    // Cancel recurring jobs, close connections, etc.
    await myQueue.cancelRecurring("my-job");
  });
}
```

### Registering shutdown hooks

`registerCleanup` only runs when a plugin is deregistered. To flush buffered
state or stop timers when the backend process itself shuts down (SIGTERM or
SIGINT, for example during a rolling deploy), register a shutdown hook:

```typescript
register: (env) => {
  env.registerShutdownHook({
    name: "flush-buffer",
    timeoutMs: 5000, // optional, default 10s
    run: async ({ signal, deadline }) => {
      // Idempotent: write buffered rows, stop the flush timer.
      await buffer.flush({ signal });
    },
  });
}
```

The hook is declared in `register` (like `registerCleanup`) rather than as a
callback next to `init`, so it can close over state that `init` creates and still
run when `init` never completed.

Semantics:

- **Order**: plugins shut down in reverse dependency order (dependents first), so
  a hook can still use the services of the plugins it depends on. Within one
  plugin, hooks run in reverse registration order.
- **Once**: each hook runs at most once. Handlers registered with
  `registerCleanup` also run at shutdown, after the plugin's hooks, and are not
  run again afterwards.
- **Timeout and isolation**: every hook has its own budget (`timeoutMs`, default
  10s), also capped by the global shutdown budget. A hook that throws or times
  out is logged and never blocks other hooks. `signal` aborts when the budget
  runs out; pass it to `fetch` and other cancellable calls.
- **What is still available**: hooks run after the HTTP server stopped accepting
  connections and in-flight requests drained. Queue workers, the cache and the
  database pools are closed after all hooks, so they are still usable.

See [Graceful shutdown](/checkstack/user-guide/reference/health-probes/#graceful-shutdown)
for the full sequence and the deployment settings.

#### What to stop and flush

Any plugin that holds state inside the process needs a hook (or a cleanup that
already does the job). Audit your plugin for:

| State | What the hook does |
| --- | --- |
| `setInterval` / `setTimeout` loops started in `init` or `afterPluginsReady` | Clear the timer. Wait for a run that is in progress (`stopAndWait`) so no query is left running when the database closes. |
| Write-behind buffers and batches (ingest writers, counters, debounced broadcasts) | Write what THIS pod holds, within `deadline`, then stop the flush timer. |
| Consumers and subscriptions you created | Dispose them (event-bus subscriptions, queue consumers). The platform also closes queue workers, but only after the hooks. |
| Listeners, sockets and long-lived responses | Stop them in a `quiesce` hook (below). |
| Child processes | Spawn through `trackSubprocess(...)` from `@checkstack/backend-api`; any child still running when the process exits is killed. |

Rules for every hook:

- **Idempotent.** The hook and a `registerCleanup` handler can both fire (process
  shutdown, then plugin removal). Share one function with `runOnce` from
  `@checkstack/backend-api`: the first call does the work, later calls return the
  same promise.
- **Only your own state, and never assume you are the last pod.** The platform
  runs as N pods sharing one database. A flush writes what this pod buffered;
  other pods flush theirs on their own shutdown. Do not delete shared rows, mark
  shared work "done" or reset shared counters from a shutdown hook.
- **A flush that cannot finish must not corrupt data.** Write in a transaction or
  with an idempotent upsert, and give up when `signal` aborts. Data that is not
  flushed is lost only if it was never durable; keep a budget (`timeoutMs`) that
  fits the write.
- **Do not keep serving.** Stop taking new work first, then flush, so nothing
  arrives after the flush.

```typescript
import { runOnce } from "@checkstack/backend-api";

register: (env) => {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = runOnce(async () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    await buffer.flush();
  });
  env.registerShutdownHook({ name: "flush-buffer", run: stop });
  env.registerCleanup(stop);
  // ... init starts `timer` and fills `buffer`
}
```

#### Quiesce hooks: stop intake and end long-lived streams

A hook declared with `phase: "quiesce"` runs right after the server stops
listening and BEFORE the request drain, in reverse dependency order, ahead of
every `flush` hook. Use it for two things:

1. **Stop intake** so a dependent's final flush is really final. The telemetry
   platform stops its syslog and watch listeners here, so the log, metric and
   trace ingest buffers (which depend on it and flush later) receive nothing after
   their last write. Satellite connections get a close frame and their in-flight
   message handlers finish here for the same reason.
2. **End long-lived HTTP responses.** An open stream (for example the AI chat
   SSE response) would hold the 10 second drain up and then be cut mid-event.
   End it from a quiesce hook with a final event the client understands.

```typescript
env.registerShutdownHook({
  name: "end-chat-streams",
  phase: "quiesce",
  timeoutMs: 3000,
  run: async () => {
    await chatStreams.endAll(); // final "server restarting" event, then [DONE]
  },
});
```

Keep quiesce hooks fast and do not flush buffers in them.

#### WebSockets

After the quiesce hooks the backend sends a close frame with code `1001`
("going away") on every open WebSocket, signal and plugin sockets alike, so
clients reconnect to another pod at once instead of waiting for a connection
reset. A plugin does not need to do anything for this. `WsConnection.close`
accepts an optional `code` and `reason` if you close a socket yourself during
shutdown. Clients should treat `1001` as a planned restart: reconnect right away
(with a little jitter) and do not count it as a failed attempt. The frontend
signal client does this.

#### `env.registerService<S>(ref: ServiceRef<S>, impl: S)`

Register a service that other plugins can use.

```typescript
const myServiceRef = createServiceRef<MyService>("my-service");

env.registerService(myServiceRef, {
  doSomething: async () => {
    // Implementation
  },
});
```

#### `env.getService<S>(ref: ServiceRef<S>): Promise<S>`

Resolve a service registered by another plugin, by its ref. This is the
runtime counterpart to declaring `deps` on `env.registerInit`: use `deps`
when you know your dependencies up front (they are resolved and injected
for you), and use `env.getService` when you must resolve an arbitrary ref
dynamically (for example, an engine that hands a `getService` to
plugin-contributed callbacks at execution time).

```typescript
import { connectionStoreRef } from "@checkstack/integration-backend";

env.registerInit({
  deps: { logger: coreServices.logger },
  init: async ({ logger }) => {
    // Resolve a cross-plugin service on demand.
    const connectionStore = await env.getService(connectionStoreRef);
    logger.debug("resolved connection store");
  },
});
```

Resolution uses the calling plugin's identity (for audit and scoped
factories) and throws a clear error if the ref is not registered - it
never silently returns `undefined`. Safe to call from `init` /
`afterPluginsReady` onward, by which point every service is registered.

> [!NOTE]
> Prefer declaring static dependencies via `env.registerInit`'s `deps`.
> Reach for `env.getService` only when the ref is not known until runtime.

> [!TIP]
> Every backend extension point, with its id, owning package, interface and a
> usage example, is listed in the generated [extension catalog](/checkstack/developer-guide/reference/extension-catalog/).

#### `env.registerExtensionPoint<T>(ref: ExtensionPoint<T>, impl: T)`

Register an implementation for an extension point.

```typescript
import { healthCheckExtensionPoint } from "@checkstack/backend-api";

env.registerExtensionPoint(healthCheckExtensionPoint, {
  id: "http-check",
  label: "HTTP Health Check",
  execute: async (config) => {
    // Implementation
  },
});
```

## Core Services

The core provides these services via `coreServices`:

### `coreServices.rpc`

The RPC service for registering oRPC routers.

**Routers are automatically mounted at:** `/api/<pluginId>/`

```typescript
const router = createMyPluginRouter(database);
rpc.registerRouter(router);  // Plugin ID auto-detected from metadata
// Procedures accessible at: /api/myplugin/<procedureName>
```

> **Critical**: The registration name must match the plugin ID exactly for frontend clients to work correctly.

Raw HTTP handlers (for libraries that bring their own handler) mount the same way with `rpc.registerHttpHandler(handler, path)`, at `/api/<pluginId><path>`.

Standards-mandated discovery documents must live at the origin ROOT, outside any plugin prefix. Register those with `rpc.registerWellKnownHandler(handler, path)`: it serves `/.well-known/<path>` and its path-suffixed variants (`/.well-known/<path>/...`, as RFC 8414 and RFC 9728 require) and passes the original request through unchanged. Core's own well-known routes win, an unmatched `/.well-known/*` path is a JSON `404`, and custom public-domain hosts never serve these paths. Use it only for discovery documents.

```typescript
// auth-backend: OAuth / MCP discovery for MCP clients
rpc.registerWellKnownHandler((req) => auth.handler(req), "oauth-protected-resource");
// GET /.well-known/oauth-protected-resource/api/ai/mcp -> auth.handler(req)
```

### `coreServices.logger`

Structured logging service.

```typescript
logger.info("Informational message");
logger.warn("Warning message");
logger.error("Error message");
logger.debug("Debug message");
```

## Contract Implementation Pattern

### 1. Define Contract in Common Package

Contracts are defined in the `-common` package using `@orpc/contract`. See [Common Plugin Guidelines](/checkstack/developer-guide/common/plugins/) for details.

### 2. Implement Contract in Backend

The backend router implements the contract using the **contract-based approach** with `implementContract()`:

```typescript
import { type ContractRouter, implementContract } from "@checkstack/backend-api";
import { myPluginContract } from "@checkstack/myplugin-common";

/**
 * Creates the router using contract-based implementation.
 * `implementContract` returns the oRPC builder with correlation and auth
 * middleware already applied, so auth and access rules are always enforced
 * from the contract's meta.userType and meta.access.
 */
const os = implementContract(myPluginContract);

export const createMyPluginRouter = (
  database: Database,
): ContractRouter<typeof myPluginContract> => {
  return os.router({
    // Handler names must match contract procedure names
    getItems: os.getItems.handler(async () => {
      // Auth and access rules auto-enforced from contract meta
      // Implementation
    }),
  });
};
```

Annotate an exported router factory with `ContractRouter<typeof contract>`. Without it, the emitted declaration names oRPC types from the copy of `@orpc/server` that `@checkstack/backend-api` resolved, which a plugin installed from npm (an isolated install) cannot name (TypeScript error TS2883). `callRouter` from `@checkstack/test-utils-backend` accepts the router's entries as they are.

### 3. Contract-Driven Security

The project uses **contract-driven security enforcement**:

- **Contracts declare** auth requirements via `.meta({ userType: "user", access: [...] })`
- **`implementContract`** applies the correlation and auth middleware itself, so these requirements are enforced at runtime for every procedure. A router cannot be built without them.

This pattern ensures security is:
- **Self-documenting**: Requirements visible in the contract
- **Automatically enforced**: No manual middleware chaining needed
- **Type-safe**: Contract meta determines context.user type

```typescript
// In contract (declaration AND enforcement):
import type { ProcedureMetadata } from "@checkstack/common";

const _base = oc.$meta<ProcedureMetadata>({});

export const myPluginContract = {
  // Requires authenticated user with specific access
  getItems: _base
    .meta({ userType: "user", access: [access.itemRead.id] })
    .output(z.array(ItemSchema)),

  // Public endpoint (no auth required)
  getPublicInfo: _base
    .meta({ userType: "anonymous" })
    .output(z.object({ version: z.string() })),

  // Service-to-service endpoint
  internalSync: _base
    .meta({ userType: "service" })
    .output(z.void()),
};
```

### 4. userType Options

| Value | Description |
|-------|-------------|
| `"anonymous"` | No authentication required (public endpoints) |
| `"user"` | Only real users (frontend authenticated) |
| `"service"` | Only services (backend-to-backend) |
| `"authenticated"` | Either users or services, but must be authenticated (default) |

### 5. Handler Type Inference

oRPC automatically infers types from the procedure chain. **Do not** add explicit type annotations to handler parameters.

```typescript
// ✅ Good - Let oRPC infer types
.handler(async ({ input, context }) => {
  // input and context are automatically typed
})

// ❌ Bad - Don't add complex type annotations
.handler(async ({ input, context }: { input: SomeType; context: SomeContext }) => {
  // This breaks inference
})
```

### 6. Contract-Level instanceAccess Override

When you have both single-resource and bulk endpoints that share the same permission but need different access control configurations, use the `instanceAccess` override at the contract level.

**Why?** Every procedure picks its own `instanceAccess` mode (`by: "parent"` for a single resource, `by: "parentRecord"` for a bulk record keyed by parent ids, ...). Instead of creating duplicate access rules, the mode is declared per procedure in the contract.

**Example:**

```typescript
import { proc, defineResource } from "@checkstack/common";

// Declare the resource once; scoping (`by: "parent"` for single
// resources, `by: "parentRecord"` for bulk) is declared per procedure in `instanceAccess`.
const incidentResource = defineResource(pluginMetadata, "incident", {
  label: "Incident",
  levels: {
    // No `isPublic`: guests get it only when an admin adds it to the
    // Anonymous role. `isPublic` is reserved for published or
    // link-shared surfaces (see scripts/anonymous-defaults.test.ts).
    read: { description: "View incidents" },
    manage: { description: "Manage incidents" },
  },
});
export const incidentAccess = { incident: incidentResource.rules };

export const incidentContract = {
  // Single endpoint - pre-check read on the system
  getIncidentsForSystem: proc({
    userType: "public",
    access: [incidentAccess.incident.read],
    instanceAccess: { by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" },
    docs: { summary: "List the incidents of one system." },
    ai: { effect: "read", description: "List the incidents of one system." },
  })
    .input(z.object({ systemId: z.string() }))
    .output(z.array(IncidentSchema)),

  // Bulk endpoint - filters a record keyed by system id AND switches to POST so the
  // potentially-large systemIds array doesn't blow past URL-length limits.
  getBulkIncidentsForSystems: proc({
    userType: "public",
    access: [incidentAccess.incident.read],  // Same access rule
    instanceAccess: { by: "parentRecord", type: catalogResourceTypes.system, action: "read", key: "incidents" },
    docs: { summary: "List the incidents of several systems." },
    ai: { effect: "read", description: "List the incidents of several systems." },
  })
    .route({ method: "POST" })                   // ← override default GET
    .input(z.object({ systemIds: z.array(z.string()) }))
    .output(z.object({ incidents: z.record(z.string(), z.array(IncidentSchema)) })),
};
```

## REST method conventions

Procedures are exposed both at `/api/{pluginId}/` (oRPC's native wire format)
and at `/rest/{pluginId}/{procedure}` (REST/OpenAPI, suitable for external
clients). The HTTP method on the REST mount is derived by the `proc()` builder
from the procedure's kind, which it reads from `ai.effect`:

| `ai.effect`                | Kind       | Default method |
|----------------------------|------------|----------------|
| `"read"`                   | `query`    | `GET`          |
| `"mutate"`, `"destructive"`| `mutation` | `POST`         |

Only a procedure with no effect to read it from (`ai: { exclude }`,
`ai: { handTool }`, `service` and `anonymous` procedures) or a read that must be
a `POST` (a validate or test call that must not be cached) sets
`operationType` by hand; `proc()` rejects a hand-set value that contradicts the
effect.

For idiomatic REST semantics, override the method by chaining
`.route({ method: "..." })` on mutations after the `proc({...})` call:

| Procedure name pattern        | Convention |
|-------------------------------|------------|
| `update*` mutation            | `.route({ method: "PATCH" })` |
| `delete*` / `remove*` mutation| `.route({ method: "DELETE" })` |
| `getBulk*` query              | `.route({ method: "POST" })` (see below) |
| Any query taking a large array input | `.route({ method: "POST" })` |

### Why bulk queries are POST

`@orpc/openapi@1.13.x` has no automatic GET→POST fallback when the URL
would exceed length limits. Bracket-notation encoding of a `string[]` of
IDs blows past the typical 8 KB cap quickly, so any query that takes a
potentially-large array input must opt out of the GET default.

### GET input-shape constraint

When a procedure is `GET`, the **top-level input schema must be an
`object`** (or `any` / `unknown`). A bare scalar like `.input(z.string())`
will cause the OpenAPI generator to throw at boot:

```text
[OpenAPIGenerator] Error occurred while generating OpenAPI for procedure
at path: <plugin>.<procedure>
When method is "GET", input schema must satisfy: object | any | unknown
```

This isn't a serializer limitation - it's that a query string needs a
field name to attach each value to, and a top-level scalar has no key.
Fix it by wrapping the input:

```typescript
// ❌ Won't generate as GET
.input(z.string())

// ✅ Idiomatic
.input(z.object({ id: z.string() }))
```

Nested objects, arrays, and `z.date()` inside the object input are all
fine - they're serialized as bracket-notation params
(`?filter[status]=active&ids[0]=a`) and `z.date()` becomes an ISO 8601
string.


**Benefits:**
- ✅ Single access rule for both single and bulk endpoints
- ✅ No duplicate access rules in the UI
- ✅ Same permission governs both endpoint types
- ✅ Clear separation between authorization (access rule) and filtering strategy (instanceAccess)

**instanceAccess modes (`by`):**

| `by` | Fields | Use case |
|------|--------|----------|
| `id` | `param` | Single resource: check access to the resource id in the input |
| `listFilter` | none | List/search: the handler applies the caller's `ReadScope` in SQL, before limit/offset |
| `record` | `key` | Record keyed by the rule's own resource ids |
| `parent` / `parentRecord` | `type`, `action?`, `idParam` / `key` | Authorize through a parent type's grants |
| `create`, `bulk`, `type`, `object`, `global` | see the teams guide | Create, bulk write, no-instance utility, generic, explicit opt-out |

See the [teams guide](/checkstack/developer-guide/backend/teams/) for every mode.

## Database Schema

### Configuration vs User Data

**Important:** Distinguish between **plugin configuration** and **user data**:

- **Plugin Configuration**: Use `ConfigService` for settings that control plugin behavior
  - Examples: Active queue provider, enabled auth strategies, API keys
  - See [Configuration Storage Guide](/checkstack/developer-guide/backend/config-service/) for details

-  **User Data**: Use custom Drizzle schemas for user-created content
  - Examples: Health check instances, catalog systems, user-created items
  - Define schema in `src/schema.ts` as shown below

> **When in doubt**: Ask "Is this controlling the plugin's behavior, or is it content users create?"  
> Behavior → ConfigService | Content → Custom schema

### Define Schema

**src/schema.ts:**

```typescript
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const items = pgTable("items", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
```

### TypeScript Configuration

Backend plugins should extend the shared backend configuration.

**tsconfig.json:**

```json
{
  "extends": "@checkstack/tsconfig/backend.json",
  "include": ["src"]
}
```

See Monorepo Tooling for more information.

### Configure Drizzle

There is no `drizzle.config.ts` to write. Every backend generates migrations with the one shared config of `@checkstack/drizzle-helper`: the schema is `src/schema.ts`, the output folder is `drizzle/`. Add the helper and drizzle-kit as dev dependencies and expose its bin as the `generate` script:

```json
{
  "scripts": { "generate": "checkstack-migrate-generate" },
  "devDependencies": {
    "@checkstack/drizzle-helper": "workspace:*",
    "drizzle-kit": "^0.31.10"
  }
}
```

### Generate Migrations

```bash
bun run generate
```

This creates migration files in `./drizzle/`. From the repository root, `bun run migrate:generate` does the same for every package and `bun run check:migrations` fails when any schema is ahead of its migrations.

### Automatic Migration

The core **automatically runs migrations** when the plugin loads. No manual migration step needed!

See [Drizzle Schema Isolation](/checkstack/developer-guide/backend/drizzle-schema/) for details.

## Router Factory Pattern

Routers should be created as factory functions that accept the plugin-scoped database instance:

```typescript
import type { SafeDatabase } from "@checkstack/backend-api";

export const createMyPluginRouter = (
  database: SafeDatabase<typeof schema>
) => {
  return os.router({
    // Procedures use the captured database, NOT context.db
  });
};
```

**Why?** The `context.db` in oRPC handlers is the admin database pool. Plugin tables are isolated in schemas like `plugin_<id>`, so using `context.db` will result in "relation does not exist" errors.

**Solution:** Capture the plugin-scoped database via the factory pattern and use it in all handlers.

## Dependency Injection

### Declaring Dependencies

```typescript
env.registerInit({
  deps: {
    rpc: coreServices.rpc,
    logger: coreServices.logger,
    myService: myServiceRef,
  },
  init: async ({ database, rpc, logger, myService }) => {
    // All dependencies are resolved and typed
  },
});
```

### Type Safety

Dependencies are fully typed. TypeScript will error if:
- You declare a dependency that doesn't exist
- You use a dependency with the wrong type
- You forget to declare a dependency you use

## Testing

### Router Tests

**src/router.test.ts:**

```typescript
import { describe, it, expect, mock } from "bun:test";
import { createMyPluginRouter } from "./router";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { call } from "@orpc/server";

describe("MyPlugin Router", () => {
  // 1. Create a mock database instance
  const mockDb = {
    select: mock().mockReturnValue({
      from: mock().mockReturnValue([
        { id: "1", name: "Test Item", description: null },
      ]),
    }),
  } as any;

  // 2. Initialize the router with the mock database
  const router = createMyPluginRouter(mockDb);

  it("getItems returns items", async () => {
    const context = createMockRpcContext({
      user: { id: "test-user", roles: ["admin"] },
    });

    // 3. Use 'call' from @orpc/server to execute the procedure
    const result = await call(router.getItems, undefined, { context });

    expect(Array.isArray(result)).toBe(true);
    expect(mockDb.select).toHaveBeenCalled();
  });
});
```

### Service Tests

**src/service.test.ts:**

```typescript
import { describe, expect, test, beforeEach } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { ItemService } from "./service";

describe("ItemService", () => {
  let db: ReturnType<typeof drizzle>;
  let service: ItemService;

  beforeEach(async () => {
    const pool = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
    });
    db = drizzle(pool, { schema });
    service = new ItemService(db);

    // Clean up
    await db.delete(schema.items);
  });

  test("creates item", async () => {
    const item = await service.createItem({
      name: "Test Item",
      description: "Test Description",
    });

    expect(item.name).toBe("Test Item");
    expect(item.id).toBeDefined();
  });
});
```

### Integration Tests

Test plugin registration and initialization:

```typescript
import { describe, expect, test } from "bun:test";
import plugin from "./index";

describe("MyPlugin Backend", () => {
  test("exports plugin", () => {
    expect(plugin.pluginId).toBe("myplugin");
    expect(plugin.register).toBeFunction();
  });
});
```

## Best Practices

### 1. Use Services for Business Logic

Don't put business logic directly in procedure handlers:

```typescript
// ❌ Bad
getItems: os.getItems.handler(async () => {
  const items = await database.select().from(schema.items);
  return items;
}),

// ✅ Good
getItems: os.getItems.handler(async () => {
  return await itemService.getItems();
}),
```

### 2. Generate IDs Server-Side

Never require IDs from the frontend. Generate them in the service layer:

```typescript
async createItem(data: NewItem) {
  const [item] = await this.database
    .insert(schema.items)
    .values({
      id: uuidv4(), // Generate ID internally
      ...data
    })
    .returning();
  return item;
}
```

### 3. Use Type Assertions for JSON Fields

Drizzle's `json()` columns infer to `unknown`. Use type assertions to bridge to your contract types:

```typescript
.handler(async () => {
  const result = await service.getItems();
  return result as unknown as Array<typeof result[number] & {
    metadata: Record<string, unknown> | null
  }>;
});
```

### 4. Log Important Events

```typescript
logger.info("Item created", { itemId: item.id });
logger.warn("Item not found", { itemId: id });
logger.error("Failed to create item", { error: err.message });
```

### 5. Write Tests

Test all services and critical paths:

```bash
bun test
```

## Troubleshooting

### 404 Errors

If your oRPC endpoints return 404:

1. Verify router is registered with `rpc.registerRouter`
2. Ensure registration name exactly matches the plugin ID
3. Check plugin initialization is executed (check backend logs)
4. Verify frontend client uses matching plugin ID

### 500 Errors

If your oRPC endpoints return 500 after routing is fixed:

1. **Missing Database Migrations**: Check backend logs for "relation does not exist"
2. **Context Database**: Ensure handlers use the captured plugin-scoped database, NOT `context.db`
3. **Validation Errors**: Check that service layer returns data matching the contract output schema

### Type Errors in Handlers

If TypeScript complains about handler types:

1. Remove explicit type annotations from handler parameters
2. Let oRPC infer types from the procedure chain
3. Ensure input/output schemas match the contract definition

## Distributing your plugin

Once your backend (and any sibling `-frontend` / `-common` packages) are
ready, package and publish them so operators can install via the runtime
Plugin Manager. The full guide - required `package.json` shape, the
`bunx @checkstack/scripts@latest plugin-pack` CLI, single-package vs `--bundle`
mode, npm / GitHub release / GitHub Enterprise / tarball-upload distribution,
and a copy-paste GitHub Actions workflow - lives in
[Plugin Distribution & Packing](/checkstack/developer-guide/architecture/plugin-distribution/).

For the dev loop itself, add `@checkstack/dev-server` as a devDependency,
wire `"dev": "checkstack-dev"` into your `package.json` scripts, and
run `bun run dev` from your plugin's repo - it boots a local Checkstack
with your plugin loaded and auth bypassed. (`bunx @checkstack/dev-server@latest`
also works as a one-shot before any install.) Full guide:
[Developing Plugins in Isolation](/checkstack/developer-guide/getting-started/plugin-development/).

Quick checklist before your first release:

1. Add `@checkstack/scripts` as a devDependency and a `pack` script to every
   package's `package.json` (the `checkstack-scripts` bin comes from that
   devDependency and resolves from `node_modules/.bin`):
   ```json
   "scripts": { "pack": "checkstack-scripts plugin-pack" }
   ```
2. Set the required `checkstack` block (`type`, `engines`) and standard
   metadata fields (`description`, `author`, `license`). `engines` is the
   Checkstack host range the plugin supports (`"^1.0.0"`); the platform refuses
   an incompatible plugin before running any of its migrations. See
   [Host compatibility](/checkstack/developer-guide/architecture/plugin-distribution/#host-compatibility-checkstackengines).
3. For multi-package plugins, declare `checkstack.bundle` on the **primary**
   only - all siblings ship at the same version.
4. Run `bun run pack` (or `bun run pack -- --bundle` for bundles) locally
   to verify metadata before pushing the release tag.
5. Use the [release workflow template](/checkstack/examples/plugin-release.yml) as a
   starting point for CI.

## Next Steps

- [Developing Plugins in Isolation](/checkstack/developer-guide/getting-started/plugin-development/) - Running Checkstack locally for plugin dev
- [Plugin Distribution & Packing](/checkstack/developer-guide/architecture/plugin-distribution/) - How to ship your plugin to operators
- [Configuration Storage](/checkstack/developer-guide/backend/config-service/) - When to use ConfigService vs custom schemas
- [Health Check Strategies](/checkstack/developer-guide/backend/healthchecks/strategies/) - Transport strategy development
- [Collector Plugins](/checkstack/developer-guide/backend/healthchecks/collectors/) - Extend strategies with diagnostic collectors
- [Frontend Plugin Development](/checkstack/developer-guide/frontend/plugins/)
- [Common Plugin Guidelines](/checkstack/developer-guide/common/plugins/)
- [Extension Points](/checkstack/developer-guide/frontend/extension-points/)
- [Versioned Configurations](/checkstack/developer-guide/backend/versioned-configs/)

## Typed clients for other plugins

Declare the plugins you call under `clients` instead of calling `rpcClient.forPlugin` in the init body. Each entry is a typed client definition; an `optional(...)` entry resolves to `undefined` when that plugin is not installed, and a required entry of a missing plugin fails the boot with a clear message.

```ts
import { optional } from "@checkstack/backend-api";

env.registerInit({
  clients: { auth: AuthApi, notification: optional(NotificationApi) },
  deps: { logger: coreServices.logger },
  init: async ({ clients: { auth, notification }, logger }) => {
    const roles = await auth.getRoles();
    await notification?.sendTransactional({ /* ... */ });
  },
});
```

A client declaration is a soft ordering hint: the called plugin initialises first unless that would close a dependency cycle, in which case the edge is dropped. `rpcClient.forPlugin` remains for code that receives the client as an argument (AI tool handlers, per-user clients).

## Cleaning up when a user is deleted

```ts
env.onUserDeleted(async ({ userId, tx }) => {
  await tx.delete(schema.preferences).where(eq(schema.preferences.userId, userId));
});
```

The handler runs from the deletion work queue with a transaction on the plugin's own schema, and a failure is retried. Pass `{ workerGroup }` as the second argument only to keep the name of a subscription that predates the default `user-cleanup`.

## Not found errors

Throw `notFound("Incident", { id })` (message `Incident <id> not found`) instead of building an `ORPCError("NOT_FOUND")`. `orThrow(value, "Incident", { id })` returns the value or throws the same error. Pass `{ message }` for custom text.
