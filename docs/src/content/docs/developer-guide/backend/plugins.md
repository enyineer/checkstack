---
title: "Backend plugin development"
description: "Write a backend plugin: createBackendPlugin and the env registration API, contract routers, resources and access, settings, jobs, hooks, lifecycle and tests."
---

A backend plugin gives Checkstack an RPC API, business logic, a database schema and hooks into other plugins. You declare the API as an oRPC contract in a `-common` package, implement it in the backend with `implementContract`, and register everything through the `env` object of `createBackendPlugin`.

This page is the reference for that registration API. To build a plugin from scaffold to published package, follow the [first plugin tutorial](/checkstack/developer-guide/getting-started/first-plugin/). To find the extension point for a particular kind of contribution (a health check strategy, a notification channel, an automation action, a dashboard widget), use the [contribution index](/checkstack/developer-guide/reference/how-to-contribute/) and the generated [extension catalog](/checkstack/developer-guide/reference/extension-catalog/).

## Scaffold a plugin

```bash
# A whole plugin (common + backend + frontend) in plugins/, no prompts
bun run create myfeature --kind full --location plugins --yes

# Only the backend package
bun run create myfeature --kind backend --location plugins --yes

# The same plugin as ONE package (checkstack.type "plugin")
bun run create myfeature --single --location plugins --yes

bun install
```

Run `bun run create` without flags to be prompted for the kind, location, name and description. The command writes one root changeset and refreshes the TypeScript references. See [Contributing](/checkstack/developer-guide/getting-started/contributing/) and [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/) for where each shape lives.

The backend package of a full plugin looks like this:

```text
plugins/myfeature-backend/
├── package.json          # checkstack.type "backend", engines, scripts
├── tsconfig.json
├── drizzle/              # generated migrations (append-only)
└── src/
    ├── index.ts          # createBackendPlugin(...)
    ├── router.ts         # implementContract(...) router
    ├── service.ts        # business logic
    ├── schema.ts         # Drizzle tables
    └── index.test.ts     # createTestPlugin + callRouterError
```

The scaffold passes `bun run typecheck`, `bun run lint`, `bun run test` and `doctor` as generated. Keep it that way as you change it.

## The plugin file

```ts
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  myfeatureResource,
  myfeatureContract,
  pluginMetadata,
} from "@acme/myfeature-common";
import * as schema from "./schema";
import { createMyfeatureRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerResource({ resource: myfeatureResource });

    env.registerInit({
      schema,
      deps: { rpc: coreServices.rpc, logger: coreServices.logger },
      init: async ({ database, rpc, logger }) => {
        const router = createMyfeatureRouter({ database });
        rpc.registerRouter({ router, contract: myfeatureContract });
        logger.debug("Myfeature backend initialized.");
      },
    });
  },
});
```

`metadata` comes from the `-common` package (`definePluginMetadata({ pluginId, title })`), so the id lives in one place. The router is mounted at `/api/<pluginId>/...` and, as REST, at `/rest/<pluginId>/...`; the plugin id is never passed to `registerRouter`. `title` is required: it is the name people read for your plugin wherever it owns something (grouped lists, problem stories). In tests build metadata with `testPluginMetadata({ pluginId })` from `@checkstack/common`, which fills a title. Code that only needs the id (a service registry factory) takes `PluginIdentity` (`pluginId` and `previousPluginIds`).

### What runs when

| Phase | You write | What belongs there |
|-------|-----------|--------------------|
| `register(env)` | `env.registerInit`, `registerResource`, `registerCapabilities`, `registerAccessRules`, `registerService`, `registerServiceFactory`, `registerExtensionPoint`, `registerCleanup`, `registerReadinessCheck`, `registerShutdownHook`, `onUserDeleted` | Declarations the host must know before it orders plugins. `register` may be `async` (the loader awaits it before sorting). Calling `env.getExtensionPoint` here throws. |
| `init` | The `init` callback of `registerInit` | Build services and routers, `rpc.registerRouter`, `env.registerSettings`, `env.registerJob`, `env.registerWorker`, contribute to other plugins' extension points. Do not call other plugins here. |
| `afterPluginsReady` | The callback of `registerInit` | Cross-plugin RPC calls, `onHook` subscriptions, `emitHook`. Receives `initResult`. |

At boot the host does this, in order:

1. Loads every plugin module and calls `register()`. A runtime-installed plugin whose `checkstack.engines` excludes this host is dropped before this step (see [Host compatibility](/checkstack/developer-guide/architecture/plugin-distribution/#host-compatibility-checkstackengines)).
2. Sorts plugins topologically from the `deps`, `clients` and registered services, then runs every plugin's migrations.
3. Calls each plugin's `init` in that order.
4. Validates every contract: its access rules are registered, each procedure has a valid `instanceAccess`, and every input field is bounded. All problems are listed at once and the boot stops.
5. Calls each plugin's `afterPluginsReady`, then emits the instance-local `pluginsReady` hook.

## The `env` registration API

| Method | Call from | Purpose |
|--------|-----------|---------|
| `registerInit({ deps, clients?, schema?, contributes?, init, afterPluginsReady? })` | `register` | The plugin's one init: dependencies, typed clients of other plugins, database schema and the two lifecycle callbacks. Call it exactly once. |
| `registerResource({ resource, inherits? })` | `register` | A team-scopable resource built with `defineResource`: its access rules, resolver and inheritance edge. |
| `registerCapabilities(capabilities)` | `register` | The capabilities that group your access rules for admins. |
| `registerAccessRules(rules)` | `register` | Rules no procedure carries (a rule used only by a handler check). |
| `registerSettings({ definition, onChange?, beforeChange? })` | `register` or `init`, before `registerRouter` | Implements the get and update procedures of a `defineSettings` definition. |
| `registerJob(job)` | `register` or `init` | A scheduled job that runs once per tick across all pods. |
| `registerWorker(worker)` | `register` or `init` | A queue worker; returns a typed `enqueue`. |
| `onUserDeleted({ handler, workerGroup? })` | `register`, `init` or `afterPluginsReady` | Clean up your data when a user is deleted. |
| `registerService({ ref, impl })` | `register` | Offer a service to other plugins. |
| `registerServiceFactory({ ref, factory })` | `register` | Offer a service that is built once per consumer: `factory({ consumer })` gets the metadata of the plugin that asks. Use it when the service must know who calls it. |
| `getService(ref)` | `init` and later | Resolve a service by ref at runtime. |
| `registerExtensionPoint({ ref, create })` | `register` | Offer an extension point other plugins contribute to. |
| `getExtensionPoint(ref)` | `init` and later | The handle for contributing to an extension point, bound to your plugin. |
| `registerCleanup({ name, run })` | `register` | Run when the plugin is removed (`reason: "uninstall"`), before another version replaces it (`reason: "upgrade"`) and at shutdown (`reason: "shutdown"`). `run` receives `{ reason }`; a failure is logged under `name`. |
| `registerReadinessCheck({ name, label, critical?, check })` | `register` | A probe on the instance's `/.checkstack/ready` endpoint, named `<pluginId>.<name>`. `name` is the stable id; `label` (a `Text`) says in words what the probe checks. `critical` defaults to `true`: a failing probe stops traffic to this pod, so set `false` for anything the pod can work without. `check` receives an abort `signal` and returns `{ ok, message? }`; the probe leaves with the plugin. |
| `registerShutdownHook(hook)` | `register` | Flush state when the process shuts down. |

Every method takes ONE typed object (single-reference lookups such as `getService(ref)` and `getExtensionPoint(ref)` take the ref itself), so adding an option later never changes a signature. `rpc.registerRouter({ router, contract, version? })`, `rpc.registerHttpHandler({ handler, path?, maxBodyBytes? })` and `rpc.registerWellKnownHandler({ handler, path })` come from `coreServices.rpc`, not from `env`.

The lists of loaded access rules, capabilities and team-scopable resource kinds are not on `env`: capabilities are `coreServices.capabilities`; the rest is a privileged host service (see [Host services](/checkstack/developer-guide/backend/services/#host-services)).

## Dependencies and typed clients

`deps` injects services from `coreServices` (or a `ServiceRef` another plugin registered). `init` always receives your plugin-scoped `database` when you pass a `schema`.

```ts
env.registerInit({
  schema,
  deps: {
    rpc: coreServices.rpc,
    logger: coreServices.logger,
    settings: coreServices.settings,
  },
  init: async ({ database, rpc, logger, settings }) => {
    /* build services, register the router */
  },
});
```

To call another plugin over RPC, declare it under `clients` instead of resolving a client by hand. Each entry is the other plugin's `Api` definition from its `-common` package. An entry wrapped in `optional(...)` is `undefined` when that plugin is not installed; a required entry of a missing plugin fails the boot with a message naming both plugins.

```ts
import { optional } from "@checkstack/backend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";

env.registerInit({
  clients: { catalog: CatalogApi, notification: optional(NotificationApi) },
  deps: { logger: coreServices.logger },
  init: async ({ logger }) => {
    logger.debug("Clients are declared here and used in afterPluginsReady.");
  },
  afterPluginsReady: async ({ clients: { catalog, notification } }) => {
    const systems = await catalog.listSystems({});
    await notification?.sendTransactional({ /* ... */ });
  },
});
```

A `clients` entry is also an ordering hint: the called plugin initializes first unless that would close a dependency cycle, in which case the edge is dropped (two plugins that call each other are fine, because the client is only used at call time). Calls to other plugins belong in `afterPluginsReady` or in handlers, never in `init`. See [Backend service-to-service communication](/checkstack/developer-guide/backend/services/).

### Passing state from `init` to `afterPluginsReady`

Build things once in `init` and return what the later phase needs. It arrives typed as `initResult`; there is no module-level holder variable to assign.

```ts
env.registerInit({
  schema,
  deps: { logger: coreServices.logger },
  init: async ({ database }) => {
    const service = new MyfeatureService(database);
    return { service };
  },
  afterPluginsReady: async ({ initResult: { service }, onHook }) => {
    onHook({
      hook: someHook,
      listener: async (payload) => service.handle(payload),
      options: { mode: "work-queue", workerGroup: "handle-something", staleAfterSeconds: "never" },
    });
  },
});
```

### One-time data upgrades

A migration file changes your own tables. When an upgrade needs more (a registry, another plugin, the secret store), run it in `afterPluginsReady` through `runUpgradeStep`. A failure then does not stop the platform from starting, and the step is repeated in the background until it succeeds. With a plain `try`/`catch`, a database that stalls for a moment leaves the work undone until somebody restarts.

```ts
import { runUpgradeStep } from "@checkstack/backend-api";

afterPluginsReady: async ({ logger, initResult: { store } }) => {
  await runUpgradeStep({
    name: "Moving widget tokens into the secret store",
    logger,
    run: () => store.moveTokensToSecrets(),
  });
},
```

`run` must be idempotent, safe on several instances at once, and must throw when anything is left to do.

The platform itself decides which data your plugin continues with, before your migrations run: after a rename (`previousPluginIds`), or when a built-in plugin has taken your id. That is repeated for up to 21 seconds and never in the background, because your migrations would then run on the wrong tables. When it keeps failing, your plugin does not start, its data stays as it was, and the next start tries again.

## Services

Register a service other plugins can depend on with a `ServiceRef`:

```ts
import { createServiceRef } from "@checkstack/backend-api";

export const myServiceRef = createServiceRef<MyService>({ plugin: pluginMetadata, id: "service" });

env.registerService({ ref: myServiceRef, impl: new MyService() });
```

To give EACH consuming plugin its own instance, one that knows who is calling (to attribute or qualify what the caller registers and to clean up when that caller is uninstalled), provide the service with `env.registerServiceFactory({ ref, factory: ({ consumer }) => service })`. The platform logger and event bus are bound this way, and so is the storage service: the namespace a plugin registers through it belongs to that plugin. Consumers depend on it exactly like any other service.

A consumer lists the ref under `deps`, which also orders initialization. Use `env.getService(ref)` only when the ref is not known until runtime; it uses your plugin's identity and throws if the ref is not registered.

## Extension points

An extension point is how a plugin lets other plugins contribute behavior (a strategy, an action, a widget). You are either the owner of a point or a contributor to one.

### Contributing

`env.getExtensionPoint(ref)` returns a handle already bound to your plugin, so a contribution takes one argument and never your metadata. Call it from `init`; calls made before the owner registered the point are buffered and replayed, so initialization order does not matter.

```ts
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";

init: async () => {
  const guidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
  guidance.register({
    id: "myfeature",
    label: "My feature",
    body: "Read {{tool:myfeature.listItems}} before changing anything.",
    tools: ["myfeature.listItems"],
  });
},
```

Some points need the contributor to exist before its consumers initialize (the queue and cache backends). Name those in `registerInit({ contributes: [point] })`; the host then initializes you before every plugin that depends on the services that point names.

### Offering a point

Create the reference in a package contributors can import, then register a factory. The factory receives the contributing plugin, so you can qualify ids and attribute failures without asking contributors for anything:

```ts
import { createExtensionPoint } from "@checkstack/backend-api";

export interface ThingExtensionPoint {
  register(thing: ThingDefinition): void;
}
export const thingExtensionPoint =
  createExtensionPoint<ThingExtensionPoint>({ plugin: pluginMetadata, id: "thing" });

// in the owner's register()
env.registerExtensionPoint({
  ref: thingExtensionPoint,
  create: ({ plugin }) => ({
  register: (thing) => registry.add({ thing, ownerPluginId: plugin.pluginId }),
}),
});
```

Use `createSingleOwnerExtensionPoint` when only one plugin may contribute (the active backend of a kind); a second contributor fails its own boot naming both plugins. Contributions can arrive during other plugins' `init`, after your own `init` ran, so read your registry lazily and never snapshot it during `init`.

A platform plugin that needs domain data must define the point and let the domain plugin contribute; it never imports the domain package. See [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/) and [Registries and extension points](/checkstack/developer-guide/backend/registries/).

## Routers and contracts

### The contract

The contract lives in `*-common` and is built with `proc()`. Its metadata is data the platform reads for authorization, REST, docs and AI tools.

```ts
import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { myfeatureAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

export const myfeatureContract = {
  listItems: proc({
    userType: "user",
    access: [myfeatureAccess.read],
    instanceAccess: { by: "global" },
    docs: { summary: "List items, newest first." },
    ai: { label: "List items", effect: "read", description: "List items, newest first." },
  })
    .input(
      z.object({
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      }),
    )
    .output(z.array(ItemSchema)),

  getItem: proc({
    userType: "user",
    access: [myfeatureAccess.read],
    instanceAccess: { by: "global" },
    docs: { summary: "Get one item." },
    ai: {
      label: "Get item",
      effect: "read",
      description: "Get one item. Find the id with {{tool:myfeature.listItems}}.",
    },
  })
    .input(z.object({ id: z.string().min(1).max(64) }))
    .output(ItemSchema),

  deleteItem: proc({
    userType: "user",
    access: [myfeatureAccess.manage],
    instanceAccess: { by: "global" },
    docs: { summary: "Delete an item." },
    ai: {
      label: "Delete item",
      effect: "destructive",
      description: "Permanently delete an item. Find the id with {{tool:myfeature.listItems}}.",
    },
  })
    .input(z.object({ id: z.string().min(1).max(64) }))
    .output(z.void()),
};

export const MyfeatureApi = createClientDefinition({ plugin: pluginMetadata, contract: myfeatureContract });
```

`userType` is one of:

| Value | Who may call |
|-------|--------------|
| `"anonymous"` | Anyone, no authentication |
| `"public"` | Anyone the rule allows, including anonymous callers that hold it |
| `"user"` | Signed-in users only. An application (API key) is refused |
| `"service"` | Backend-to-backend calls only (`serviceScope` can restrict the plugin ids) |
| `"authenticated"` | Signed-in users, applications and services |

The types enforce the rest of the metadata:

- `ai` is required on every `user`, `public` and `authenticated` procedure: `{ label, effect, description }`, a deliberate `{ exclude }` with a reason, or `{ handTool }` for a cross-procedure workflow. A `mutate` or `destructive` effect generates the mutation tool, its dry run and the confirm card (`preview`) from the procedure, so you do not hand-write a propose tool. `service` and `anonymous` procedures carry `docs` and no `ai`.
- The operation (query or mutation) is derived from `ai.effect`. Only a procedure with nothing to derive it from (`exclude`, `handTool`, `service`, `anonymous`) or a read that must be a `POST` states `operationType` itself.
- `instanceAccess` is required whenever `access` names a rule minted by `defineResource`. `{ by: "global" }` is the explicit "not team-scoped" marker.
- Optional metadata: `deletes` (drop team grants of deleted objects), `gitops: { kind, idParam }` (enforce the GitOps lock), `emits` (broadcast a signal after a successful call), `accessNote` (document handler-enforced authorization), `interactiveOnly` (refuse access tokens and connected apps, see [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/)), `deprecated`.

See [Common plugin guidelines](/checkstack/developer-guide/common/plugins/) and the AI parity requirements in [AI tool registry](/checkstack/developer-guide/ai/tool-registry/).

### `instanceAccess` modes

Exactly one mode per procedure, as a discriminated union on `by`:

| `by` | Fields | Use |
|------|--------|-----|
| `global` | none | The endpoint is deliberately not team-scoped; only global rules count |
| `id` | `idParam` | One resource named by an input id |
| `listFilter` | none | List or search over the rule's own type; the handler applies the caller's read scope in SQL before limit and offset |
| `record` | `key` | A record keyed by the rule's own resource ids |
| `create` | `teamIdParam?`, `idField?`, `parent?`, `alsoAcceptCreatorOf?` | Create a resource; the owning-team grant is written for the new id |
| `parent` | `type`, `action?`, `idParam` | Authorize through a parent resource (an incident "for" a system) |
| `parentRecord` | `type`, `action?`, `key` | A record keyed by parent ids, such as a bulk read keyed by system id |
| `bulk` | `idsParam` | A bulk write; the handler mutates only `context.bulkAccess[idsParam].authorizedIds` |
| `type` | `action?` | A no-instance utility endpoint a team-scoped manager still needs (a strategy list, an editor helper) |
| `object` | `typeParam`, `idParam`, `action?` | The resource type is itself an input (generic relation endpoints) |

Pick the mode by hand: no check flags a `global` endpoint that a team-scoped manager needs. A list handler must read its scope with `readScopeOf({ context })` and filter with `readScopeSql`. [Teams and resource-level access control](/checkstack/developer-guide/backend/teams/) explains every mode and the rules for authorization that no mode can express.

### REST conventions

Every procedure is served at `/rest/<pluginId>/<procedure>` as well. A read is a `GET` and a mutation a `POST` by default. Chain `.route({ method })` to change it: `PATCH` for `update*`, `DELETE` for `delete*` and `remove*`, and `POST` for any read with a large array input (`getBulk*`), because a long id list overflows a URL. A `GET` procedure needs an object input schema (`z.object({ id: z.string() })`, never a bare `z.string()`), or OpenAPI generation fails at boot.

### The router

Implement the contract with `implementContract`. It returns the oRPC builder with correlation and auth middleware already applied, so user type and access rules are enforced for every procedure and cannot be forgotten. Annotate the factory with `ContractRouter` so the emitted declaration does not name oRPC types from a copy a plugin installed from npm cannot resolve (TypeScript error TS2883).

```ts
import {
  type ContractRouter,
  type SafeDatabase,
  implementContract,
  orThrow,
} from "@checkstack/backend-api";
import { myfeatureContract } from "@acme/myfeature-common";
import type * as schema from "./schema";
import { MyfeatureService } from "./service";

const os = implementContract(myfeatureContract);

export function createMyfeatureRouter({
  database,
}: {
  database: SafeDatabase<typeof schema>;
}): ContractRouter<typeof myfeatureContract> {
  const service = new MyfeatureService(database);

  return os.router({
    listItems: os.listItems.handler(async ({ input }) => service.listItems(input)),
    getItem: os.getItem.handler(async ({ input }) =>
      orThrow({ value: await service.getItem(input.id), what: "Item", id: input.id }),
    ),
    deleteItem: os.deleteItem.handler(async ({ input }) => {
      await service.deleteItem(input.id);
    }),
  });
}
```

`rpc.implement(contract)` on `coreServices.rpc` is the same builder. Do not annotate handler parameters; oRPC infers `input` and `context` from the procedure chain, and an explicit annotation breaks inference.

Capture the plugin-scoped `database` in the factory and use it in every handler. `context.db` is the admin pool; plugin tables live in a `plugin_<id>` schema, so using it fails with "relation does not exist".

Throw `notFound({ what: "Incident", id })` (message "This incident no longer exists.", with the id in the error's `data`) instead of building an `ORPCError("NOT_FOUND")`. `orThrow({ value, what: "Incident", id })` returns the value or throws the same error; pass `message` for custom text.

### Versions and raw handlers

A contract is served at `/api/<pluginId>/v<N>/...`, where `N` is `pluginMetadata.apiVersion` (default 1); the unversioned path is a permanent alias of v1. To serve a second version next to the first, register one router per version with `rpc.registerRouter({ router, contract, version: 2 })`. A released version is frozen. See [API versioning](/checkstack/developer-guide/architecture/api-versioning/).

`rpc.registerHttpHandler({ handler, path })` mounts a raw handler (for a library that brings its own, such as an OAuth callback) at `/api/<pluginId><path>`. Contract procedures and raw handlers accept a request body of up to 5 MiB. Pass `maxBodyBytes` for another limit: a higher one for an upload that you stream, a lower one for a webhook whose bodies are small. Raw handlers and WebSockets are not contract procedures and are never versioned. A public endpoint whose URL is pasted into other systems (a crontab, a CI pipeline) can instead be mounted at a short, stable top-level path that does not carry the plugin id with `rpc.registerHttpHandler({ handler, mount: { segment: "push", secretPathSegments: 1 }, maxBodyBytes })`: the handler then serves every path under `/api/push`, runs BEFORE platform authentication (it owns authenticating its callers), is never shadowed by a plugin whose id is `push` (the plugin wins), is never served on a status page's custom domain, and has its first `secretPathSegments` path segments replaced with `[redacted]` in the request logs. Standards-mandated discovery documents live at the origin root: register them with `rpc.registerWellKnownHandler({ handler, path })`, which serves `/.well-known/<path>` and its path-suffixed variants.

## Access: resources, rules and capabilities

Declare a team-scopable resource once in `*-common` with `defineResource`. The noun, the rules for each level, the branded resource type and the keys team grants are stored under all derive from that one call:

```ts
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export const incidentResource = defineResource({
  plugin: pluginMetadata,
  id: "incident",
  label: "Incident",
  labelPlural: "Incidents",
  levels: {
    read: { description: "View incidents" },
    operate: { description: "Respond to incidents" },
    manage: { description: "Manage incidents" },
  },
});
export const incidentAccess = incidentResource.rules; // read, operate, manage
export const incidentResourceTypes = { incident: incidentResource.type };
```

`defineResource({ plugin: pluginMetadata, id: "healthcheck", ... })` keys grants on `healthcheck.healthcheck`. Name the noun the clean thing the user manages and use `resource.type` everywhere; never type the string by hand. The backend registers the whole resource in one call:

```ts
register(env) {
  const registration = env.registerResource({
    resource: incidentResource,
    inherits: { parent: catalogSystemResource, kind: "operational" },
  });

  env.registerInit({
    schema,
    deps: { logger: coreServices.logger },
    init: async ({ database }) => {
      const service = new IncidentService(database);
      // The resolver and link lookups need the database, so they are given in init.
      registration.provide({
        resolver: { resolve, search },
        links: {
          parentsOf: service.listSystemIdsByIncident,
          childrenOf: service.listIncidentIdsBySystems,
        },
      });
      // After every committed change to the parent links:
      // await registration.linksChanged();
      // Before an edit that can remove links:
      // await registration.beforeLinksChange({ id, parentIds });
    },
  });
}
```

`provide` may be called more than once and the parts merge. Declaring `inherits` without ever supplying `links` fails the boot. The resolver's read rule is derived from the resource. `rpc.registerRouter` registers the access rules the contract uses; call `env.registerAccessRules([...])` only for rules no procedure carries. A rule that guards no team-scopable object (a settings page) is a standalone `defineAccessRule({ plugin: pluginMetadata, resource, level, description })`.

### Roles get access through capabilities

Plugins do not assign rules to roles. A capability is a titled bundle of rules, and the preset roles are computed from the capability registry. A resource whose rules no capability claims gets derived view, operate and edit capabilities, so a new plugin is reachable out of the box. Declare your own with `defineCapabilities` in `*-common` and `env.registerCapabilities(Object.values(...))` for finer titles, `requires` across plugins or admin-level rules.

```ts
export const itemCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewItems: {
      title: "View items",
      description: "See items.",
      level: "view",
      rules: [itemAccess.read],
    },
    manageItems: {
      title: "Manage items",
      description: "Create, change and delete items.",
      level: "edit",
      rules: [itemAccess.manage],
      requires: ["viewItems"],
    },
  },
});
```

Rule ids, resource types and capability ids are persisted in roles and grants. Never change a noun or a plugin id without a forward-only data migration. See [Capabilities](/checkstack/developer-guide/backend/capabilities/) and the frontend half in [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/).

## Settings

A set of plugin settings (one stored object with a get and an update procedure) is declared once with `defineSettings` in `*-common`, which emits the contract procedures, the AI descriptions and the stored shape. The backend implements them with one call and reads the value with `settings.get(def)`:

```ts
init: async ({ settings, rpc }) => {
  // BEFORE rpc.registerRouter: the host merges the settings procedures into your router.
  env.registerSettings({
    definition: findabilitySettings,
    onChange: ({ value }) => findability.applySettings({ settings: value }),
  });
  rpc.registerRouter({ router, contract: myfeatureContract });
},
```

Your own router omits the procedures `defineSettings` emitted. See [Plugin settings](/checkstack/developer-guide/backend/settings/). Use `ConfigService` only for the versioned configuration of registered strategies and similar extension-point definitions ([Configuration storage](/checkstack/developer-guide/backend/config-service/), [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/)); content users create belongs in your own Drizzle tables.

## Jobs and workers

`env.registerJob` runs a function on a schedule once per tick across all pods. The framework derives the queue, consumer group and recurring-job key from your plugin id and the job `id`, keeps exactly one schedule however many pods run, catches and logs failures, and cancels schedules of your plugin that no job claims anymore.

```ts
// jobs.ts: export the persisted half so a test can pin it
import {
  OUTWARD_STALE_AFTER_SECONDS,
  type JobSpec,
  type WorkerSpec,
} from "@checkstack/backend-api";

export const sweepJob = {
  id: "sweep",
  // What it does, in plain words: people read it in the list of jobs.
  label: "Delete old reports",
  cron: "17 * * * *",
} satisfies JobSpec;
export const exportWorker = {
  id: "export",
  label: "Create a report",
  retries: 3,
  // Somebody waits for it: not worth much tomorrow.
  staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
} satisfies WorkerSpec;
```

```ts
init: async ({ logger }) => {
  env.registerJob({
    ...sweepJob,
    run: async () => {
      await pruneOldRows();
    },
  });

  const exports = env.registerWorker({
    ...exportWorker,
    // Required: every job is parsed with it before the handler runs.
    payload: z.object({ reportId: z.string() }),
    handler: async ({ data }) => {
      await buildExport(data);
    },
  });
  // Anywhere later (a router, a hook): enqueue typed work.
  await exports.enqueue({ data: { reportId: "r1" }, startDelay: 5 });
},
```

A schedule is `cron` or `intervalSeconds`. A worker's `payload` schema types the handler and `enqueue`, and a job that does not match it is moved to failed without retries (see [Payload schemas](/checkstack/developer-guide/backend/queue-system/#payload-schemas)). Queue names are persisted in the queue backend, so a job that predates the naming convention pins its old strings with `names`. See [Queue system](/checkstack/developer-guide/backend/queue-system/) for retries (a handler can see a job twice), deduplication and the naming rules.

## Hooks and events

Hooks are typed events plugins emit and subscribe to across the cluster. Declare a hook as data with `defineHook` (in a `*-common` package when a frontend or another plugin needs the payload shape):

```ts
import { defineHook } from "@checkstack/common";
import { z } from "zod";

export const itemCreatedHook = defineHook({
  plugin: pluginMetadata,
  id: "item.created",
  payload: z.object({ itemId: z.string() }),
  // bestEffort: true,  // log and swallow a delivery failure instead of throwing at the emitter
});
```

The id is persisted (queued deliveries and consumer groups derive from it). A hook also takes an optional `version` (the payload schema version, default `1`; bump it for a payload change that is not backward compatible), a one-sentence `description` (shown in event pickers and docs) and `legacyIds`. To rename a hook without stranding queued deliveries, keep the old id in `legacyIds`: the event bus keeps draining those queues into the same consumer groups. List old ids oldest first, and append when you rename again: the queue keeps the name of the first entry.

```ts
export const itemDeletedHook = defineHook({
  plugin: pluginMetadata,
  id: "item.deleted",
  description: "An item was deleted; remove data keyed by its id.",
  payload: z.object({ itemId: z.string() }),
  legacyIds: ["myfeature.item.removed"], // the id before the rename
});
```

> [!IMPORTANT]
> Subscribers must ignore unknown values of a closed payload enum (an incident action, a source kind). Adding a value to a hook payload enum is not a breaking change; a subscriber that throws on an unknown value is.

Payloads travel over a durable queue, so a payload schema must be serializable: use plain zod object, array and primitive schemas, never `z.custom` over a class or a function.

Emit from a handler with `context.emitHook({ hook, payload })`, or from `afterPluginsReady` with `emitHook({ hook, payload })`. Subscribe in `afterPluginsReady` with `onHook({ hook, listener, options })`:

```ts
afterPluginsReady: async ({ onHook }) => {
  // broadcast: every instance receives it
  onHook({
    hook: itemCreatedHook,
    listener: async ({ itemId }, meta) => {
      /* meta?.actor: who caused it, meta?.eventId: the same on every delivery */
    },
    options: { mode: "broadcast" },
  });

  // work-queue: one instance handles it, with retries
  onHook({
    hook: itemCreatedHook,
    listener: async ({ itemId }) => syncToDatabase({ itemId }),
    options: {
      mode: "work-queue",
      workerGroup: "item-sync",
      maxRetries: 5,
      staleAfterSeconds: "never", // a late sync is still right
    },
  });

  // instance-local: in memory, not distributed
  onHook({
    hook: coreHooks.pluginDeregistering,
    listener: async () => closeLocalResources(),
    options: { mode: "instance-local" },
  });
},
```

| Mode | Delivery | Use for |
|------|----------|---------|
| `work-queue` | One instance per event, retried when the listener throws; `workerGroup` is required and namespaced by plugin id | Database writes, external API calls |
| `broadcast` | Every running instance, not retried | State of the process: a local cache, open sockets |
| `instance-local` | In memory on this instance | Cleanup, shutdown |

The mode is required, and with `work-queue` also `staleAfterSeconds`: how old an event may be after a downtime and still be handled. A work-queue listener can see an event twice, so make it idempotent. See [Subscribe and choose a mode](/checkstack/developer-guide/backend/hooks/#subscribe-and-choose-a-mode) for the guarantees.

> [!WARNING]
> Use a different `workerGroup` for every subscription of your plugin, also across hooks. A duplicate stops the boot. The name is persisted: renaming it strands queued deliveries.

### Subscribing outside `afterPluginsReady`

A service that is built later (a listener manager started on demand, a worker bootstrap) takes `coreServices.eventBus` as a dependency. The bus is bound to your plugin, so it has no `pluginId` argument, and every subscription it makes is tracked: uninstalling the plugin removes them, exactly like `onHook`.

```ts
const unsubscribe = await eventBus.subscribe({
  hook: sourceChangedHook,
  listener: async ({ sourceId }) => reconcile({ sourceId }),
  options: { mode: "broadcast" },
});
await eventBus.emit({ hook: sourceChangedHook, payload: { sourceId } });
// unsubscribe() removes this subscription earlier than the uninstall would.
```

### Event actor

Every emitted hook carries the actor that caused it (`user`, `application`, `service` or `system`), captured from the request context; background emits default to `system`. Listeners receive it as the optional second argument, and automations see it as `trigger.actor`, so a trigger filter can gate on it (`{{ trigger.actor.type == "system" }}`). `trigger.id` and `trigger.event` are available on every trigger as well.

### Core hooks

`coreHooks` from `@checkstack/backend-api`:

| Hook | Payload | Description |
|------|---------|-------------|
| `accessRulesRegistered` | `{ pluginId, accessRules }` | A plugin registered access rules |
| `configUpdated` | `{ pluginId, key, value }` | Configuration or a setting changed (value redacted) |
| `userDeleted` | `{ userId }` | A user was deleted; prefer `env.onUserDeleted` |
| `signInsRevoked` | `{}` | Sign-ins were revoked (signed out elsewhere, an account taken over); check open connections again |
| `resourceCreated` | `{ resourceType, ids }` | Resources of a team-scopable type were created (a system, a health check, ...) |
| `resourceUpdated` | `{ resourceType, ids, changedFields? }` | Resources changed; without `changedFields`, treat everything as changed |
| `resourceDeleted` | `{ resourceType, ids }` | Resources were deleted. Subscribe if you store ids of another plugin's resource, and remove your rows for them |
| `pluginInitialized` | `{ pluginId }` | A plugin finished `init`; `pluginId` is its `metadata.pluginId` |
| `pluginsReady` | none | Instance-local: every plugin's `afterPluginsReady` completed at boot |
| `pluginInstallationRequested` | `{ packageName, pluginPath }` | Install broadcast; `packageName` is the npm package name |
| `pluginInstalling` | `{ packageName }` | Instance-local: loading on this instance |
| `pluginInstalled` | `{ packageName, version, hasFrontendRemote? }` | A package is installed and loaded on this pod; `packageName` is the npm package name and `hasFrontendRemote` is true for a `frontend` or single-package `plugin` runtime package (it drives the browser signal) |
| `pluginDeregistrationRequested` | `{ packageName, deleteSchema }` | Deregistration broadcast; `packageName` is the npm package name of the `plugins` row |
| `pluginDeregistering` | `{ packageName, metadataPluginId?, reason }` | Instance-local: cleanup on this instance, before the teardown. `metadataPluginId` is the id the package registered under (absent for a `common` or `frontend` package) |
| `pluginDeregistered` | `{ packageName, metadataPluginId?, hasFrontendRemote? }` | A package is fully removed. `metadataPluginId` is the `metadata.pluginId` its access rules (`<id>.*`), schema (`plugin_<id>`) and settings are keyed by, absent for a package without a backend part. `hasFrontendRemote` is read from the shared `plugins` row before teardown |
| `platformShutdown` | `{ reason }` | The platform is shutting down |

`pluginInitialized` and `accessRulesRegistered` are emitted during boot, before `afterPluginsReady`. A subscription made there sees only plugins installed later.

### Cleaning up when a user is deleted

```ts
register(env) {
  env.onUserDeleted({
    handler: async ({ userId, tx }) => {
    await tx.delete(schema.preferences).where(eq(schema.preferences.userId, userId));
  },
  });
}
```

The handler runs once per cluster from the deletion work queue, in a transaction on your plugin's own schema, and a failure is retried. Pass `{ workerGroup }` only to keep the name of a subscription that predates the default `user-cleanup`.

## Lifecycle: readiness, cleanup and shutdown

### Readiness probes

A plugin that depends on external connectivity contributes a probe to the `/.checkstack/ready` endpoint. `/.checkstack/ready` does not return 200 while a critical probe fails, which keeps orchestrators from sending traffic to a pod that is not usable.

```ts
// in register(env); reported as "myfeature.upstream"
env.registerReadinessCheck({
  name: "upstream",
  label: "Upstream connection pool",
  critical: true,
  check: async ({ signal }) => ({ ok: pool.isConnected(), message: pool.isConnected() ? undefined : "pool not connected" }),
});
```

The probe's name is qualified with your plugin id and it leaves `/.checkstack/ready` when the plugin is uninstalled. A probe that takes longer than five seconds fails with "timed out"; its `signal` aborts then, so pass it on to stop the work. Keep a probe under a second; cache the last result for slow checks. See [Health and readiness probes](/checkstack/user-guide/reference/health-probes/).

### Cleanup on deregistration

```ts
register(env) {
  // Runs LIFO when the plugin is deregistered (and at shutdown, after its shutdown hooks).
  env.registerCleanup({
    name: "cancel-recurring-job",
    // `reason` is "uninstall", "upgrade" (another version takes over) or "shutdown".
    run: async ({ reason }) => {
      await myQueue.cancelRecurring({ jobId: "my-job" });
    },
  });
}
```

When a plugin is installed, upgraded or removed at runtime, every instance loads, replaces or unloads it locally (`pluginInstalling` and `pluginDeregistering` fire locally); see [Upgrading and downgrading](/checkstack/developer-guide/architecture/plugin-distribution/#upgrading-and-downgrading).

### Package name versus plugin id

A runtime plugin has two identities. The npm **package name** (`@acme/widget-backend`, or `@acme/widget` for a single-package plugin) keys the `plugins` row, the stored artifact, the `node_modules` directory and the browser signal. The **plugin id** (`metadata.pluginId`, for example `widget`) keys everything the plugin registers while it runs: its routers, cleanup handlers, hook subscriptions, jobs, collectors, access rules (`widget.*`), extension points, settings, the `plugin_widget` Postgres schema and its `plugin_configs` rows.

Uninstall starts from the package name and tears down by the plugin id. Every instance records the id in `plugins.metadata_plugin_id` when it loads the backend part, so the originator's data deletion and every replica's teardown resolve the same id. A `common` or `frontend` package of a bundle registers nothing in-process: its row has no id, and the hooks carry no `metadataPluginId` for it. Orphan cleanup that is keyed by plugin id must read `metadataPluginId` and skip the hook when it is absent:

```ts
onHook({
  hook: coreHooks.pluginDeregistered,
  listener: async ({ packageName, metadataPluginId }) => {
    if (!metadataPluginId) return; // a package without a backend part
    await removeOwnedBy({ pluginId: metadataPluginId });
  },
  options: { mode: "work-queue", workerGroup: "my-orphan-cleanup", staleAfterSeconds: "never" },
});
```

### Shutdown hooks

Use `registerCleanup` for what must go when the plugin leaves a running process. To flush buffered state or stop timers when the process itself shuts down (SIGTERM or SIGINT, for example during a rolling deploy), register a shutdown hook from `register`, so it can close over state `init` creates and still run when `init` never completed:

```ts
import { runOnce } from "@checkstack/backend-api";

register(env) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = runOnce(async () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    await buffer.flush();
  });
  env.registerShutdownHook({ name: "flush-buffer", timeoutMs: 5000, run: stop });
  env.registerCleanup({ name: "cleanup", run: stop });
}
```

- **Order:** plugins shut down in reverse dependency order, so a hook can still use the services of the plugins it depends on. Within one plugin, hooks run in reverse registration order.
- **Once, isolated, bounded:** each hook runs at most once with its own budget (`timeoutMs`, default 10 seconds, also capped by the global budget). One that throws or times out is logged and never blocks the others. `signal` aborts when the budget runs out; pass it to `fetch` and other cancellable calls.
- **What is still available:** hooks run after the server stopped accepting connections and in-flight requests drained. Queue workers, the cache and the database pools close after all hooks.
- **Idempotent and local:** a hook and a `registerCleanup` handler can both fire, so share one function with `runOnce`. Flush only what this pod holds; never delete shared rows or reset shared counters, because other pods flush their own state.
- **Child processes:** spawn through `trackSubprocess(...)`; any child still running at exit is killed.

A hook declared with `phase: "quiesce"` runs right after the server stops listening and before the request drain, ahead of every flush hook. Use it to stop intake (close listeners) or to end long-lived responses such as SSE streams, and keep it fast. After the quiesce hooks the backend closes every open WebSocket with code `1001`, and clients reconnect to another pod; you do nothing for that. See [Graceful shutdown](/checkstack/user-guide/reference/health-probes/#graceful-shutdown).

## Translatable labels

User-facing names on definitions you register (strategies, actions, widgets, resources, capabilities, settings pages) take a `Text`: a plain English string or a message ref from `defineMessages`. Backend code that renders one (a notification, an API response, an AI tool description) calls `resolveText`, which is English-only in 1.0:

```ts
import { defineMessages, resolveText } from "@checkstack/common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: { widget: "Widget", widgets: "Widgets" },
});
const widgetResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: messages.widget,
  labelPlural: messages.widgets,
  levels: { read: { description: "View widgets" }, manage: { description: "Edit widgets" } },
});
resolveText(messages.widget); // "Widget"
```

Declare messages once per plugin in `*-common`. A message key must not contain a dot; it is qualified with the plugin id. See [Registries and extension points](/checkstack/developer-guide/backend/registries/).

## Database

Every backend plugin gets an isolated PostgreSQL schema (`plugin_<pluginId>`). Define tables in `src/schema.ts` with plain Drizzle `pgTable` (never `pgSchema()`) and pass the module as `schema` to `registerInit`; `init` then receives a typed `database` that blocks the relational query API, which would bypass the isolation.

```ts
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const items = pgTable("items", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
```

There is no `drizzle.config.ts` to write. Every backend generates migrations with the shared config of `@checkstack/drizzle-helper`: add it and `drizzle-kit` as dev dependencies and expose its bin as the `generate` script (the scaffold does):

```json
{
  "scripts": { "generate": "checkstack-migrate-generate" },
  "devDependencies": {
    "@checkstack/drizzle-helper": "workspace:*",
    "drizzle-kit": "^0.31.10"
  }
}
```

```bash
bun run generate            # in the package: writes the next migration into drizzle/
bun run migrate:generate    # from the repo root: every package
bun run check:migrations    # in this repository: fails when a schema is ahead of its migrations
```

Migrations are append-only and applied automatically when the plugin loads. Never edit, rename or delete an existing migration; to change the schema, change `schema.ts` and generate a new one. See [Drizzle schema isolation](/checkstack/developer-guide/backend/drizzle-schema/).

## AI parity

Anything a user can do in the UI, an AI agent must be able to do with the same permissions. For a backend plugin that means: every procedure declares `meta.ai` (`bun run doctor` checks it in your plugin, `bun run check:ai-exposure` in this repository), the pluggable parts you offer are listed by a read tool instead of prose, and non-trivial creation goes through a `mutate` tool whose dry run validates the whole draft. Contribute a guidance section through `aiGuidanceExtensionPoint` (as above) that says how to use your tools well. A plugin in this repository that adds hand-authored tools or guidance also goes into `HAND_AUTHORED_SOURCES` in `scripts/check-ai-surface.ts`. See [Registering AI tools](/checkstack/developer-guide/ai/registering-tools/).

## Testing

`@checkstack/test-utils-backend` runs your real `register()` and `init()` against fake core services and calls procedures through the real middleware chain. The scaffold ships this test:

```ts
import { describe, it, expect } from "bun:test";
import {
  callRouterError,
  createTestPlugin,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { myfeatureContract } from "@acme/myfeature-common";
import myfeatureBackend from "./index";
import type { createMyfeatureRouter } from "./router";

describe("myfeature backend", () => {
  it("registers its router for the contract", async () => {
    const t = createTestPlugin({ plugin: myfeatureBackend });
    await t.init();
    expect(t.routers.map((router) => router.contract)).toEqual([myfeatureContract]);
  });

  it("refuses a signed-in user who holds no rule", async () => {
    const t = createTestPlugin({ plugin: myfeatureBackend });
    await t.init();
    const router = t.routerAt<ReturnType<typeof createMyfeatureRouter>>();

    const error = await callRouterError({
      procedure: router.listItems,
      input: { limit: 10 },
      as: userPrincipal({ id: "nobody", rules: [] }),
    });

    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });
});
```

`createTestPlugin` also exposes what the plugin registered (`jobs`, `workers`, `resources`, `settings`, `contributions`, `shutdownHooks`) and drives it (`runJob`, `runWorker`, `fireHook`, `deleteUser`, `afterPluginsReady`, `boot`). `callRouter`, `userPrincipal`, `adminPrincipal`, `teamPrincipal`, `servicePrincipal` and `anonymousPrincipal` call a procedure as each kind of caller, which is how you test instance access. `mockApi` and `createMockRpcClient` stub the plugins you call. Run tests with `bun run test`, never bare `bun test`, so the harness excludes the integration lane and groups files that mutate globals. See [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/) and the [integration test lane](/checkstack/developer-guide/testing/integration-lane/) for the real-Postgres tests.

## Best practices

- Keep business logic in a service class, not in procedure handlers. Handlers parse nothing and decide nothing beyond authorization shape.
- Generate ids on the server; never require them from the frontend.
- State that matters must work across pods. The platform runs as N pods sharing one database, so a value cached in process memory is invisible to the others. Read from your tables, or use the shared cache (`CacheManager`) and invalidate it on every mutation.
- Drizzle `json()` columns infer to `unknown`; bridge them with a Zod parse at the service boundary rather than casts.
- Use the plugin-scoped `logger` (it already carries the plugin id) and structured fields, not string prefixes.

## Troubleshooting

An error with a code such as `[CSP410]` is explained on [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/). For everything else:

| Symptom | Check |
|---------|-------|
| 404 from your endpoints | The router is registered with `rpc.registerRouter` in `init`, the frontend client uses the `Api` definition of the same plugin id, and the backend logs show the plugin loaded |
| 500 with "relation does not exist" | Migrations did not run, or a handler used `context.db` instead of the captured plugin-scoped database |
| 500 on a response | The service returned data that does not match the contract output schema |
| A team-scoped user gets 403 | The procedure uses `instanceAccess: { by: "global" }`; pick `type`, `id`, `parent` or another mode |
| Type error in a handler | Remove explicit parameter annotations and let oRPC infer them |
| TS2883 on an exported router | Annotate the factory return type with `ContractRouter<typeof contract>` |
| Boot fails naming `getExtensionPoint` | You called it in `register()`; move the contribution to `init` |

## Distributing your plugin

Pack and publish the plugin so operators can install it from the Plugin Manager. [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/) covers the `package.json` shape, `checkstack.engines`, `plugin-pack` and the `doctor` checks it runs, single-package versus bundle, the CI workflow and the distribution channels. For the dev loop, add `@checkstack/dev-server` as a dev dependency, wire `"dev": "checkstack-dev"` into your scripts and run `bun run dev`; see [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/).

## Next steps

- [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/): scaffold to published package
- [How to contribute to each extension point](/checkstack/developer-guide/reference/how-to-contribute/)
- [Extension catalog](/checkstack/developer-guide/reference/extension-catalog/): every slot and extension point, generated
- [Frontend plugin development](/checkstack/developer-guide/frontend/plugins/) and [Common plugin guidelines](/checkstack/developer-guide/common/plugins/)
- [Plugin architecture overview](/checkstack/developer-guide/architecture/plugin-system/) and [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/)
- [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/)
