---
title: "Upgrading to 1.0 for plugin authors"
description: "What a Checkstack plugin looks like in 1.0: package layout, registration, access, labels, AI parity, testing and tooling, with the canonical snippet for each."
---

Checkstack 1.0 freezes the plugin API. No third-party plugins existed before 1.0, so there is nothing to migrate and this page is not a changelog of earlier releases. It describes what a plugin looks like in 1.0, area by area, with the canonical snippet for each and a link to the guide page that goes deeper. If you run Checkstack rather than build plugins, there is nothing to do: see [Upgrading to 1.0](/checkstack/user-guide/installation/upgrading-to-1-0/). Plugin authors are the only people who ever need a migration guide.

The fastest way to see every area working together is to scaffold a plugin and read it. `create-checkstack-plugin` writes a single-package plugin with a real contract, router, page and tests, and the snippets below are taken from that scaffold.

```bash
bunx create-checkstack-plugin@latest my-plugin
```

## What stays stable

From 1.0 the RPC contracts, `*-common` exports, extension points, slots, routes, GitOps kinds and the SDK follow SemVer. A contract version is frozen once released, a deprecated procedure stays for at least one minor release, and a breaking contract change ships as a new version served next to the old one. The policy and the checks that enforce it are on [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/).

`checkstack.engines` (see below) is how your plugin states which hosts it supports, and `checkstack-scripts compat` tells you whether the `@checkstack/*` symbols you import still exist in a given host.

## Package layout

A third-party plugin is ONE npm package. It declares `checkstack.type: "plugin"` and exposes its three parts as entry points of the `exports` map:

```json
{
  "name": "@acme/widget",
  "type": "module",
  "exports": {
    "./common": { "import": "./src/common/index.ts" },
    "./backend": { "import": "./src/backend/index.ts" },
    "./frontend": { "import": "./src/frontend/index.tsx" }
  },
  "files": ["src", "dist", "drizzle", "!src/**/*.test.ts", "!src/**/*.test.tsx"],
  "checkstack": {
    "type": "plugin",
    "engines": "^1.0.0",
    "apiVersion": 1
  }
}
```

- `src/common` holds the contract, access rules, routes, schemas and metadata. Both other parts import it.
- `src/backend` default-exports the `BackendPlugin`. `src/frontend` default-exports the `FrontendPlugin` and is built as a Module Federation remote.
- `checkstack.engines` is a semver range of the Checkstack host release you support. The host reads it at install and at boot, before any migration runs, and refuses an incompatible plugin with a clear message. Every package outside the first-party `@checkstack/*` scope must declare it, and `doctor` flags a range with no upper bound (use `^1.0.0`, not `>=1.0.0`).
- The plugin id lives in code only: `definePluginMetadata({ pluginId, title })`. `plugin-pack` writes `checkstack.pluginId` into the packed `package.json`, and `doctor` fails when a hand-written value disagrees. Do not add the field yourself.
- The three-package form (`*-common`, `*-backend`, `*-frontend`, each with its own `checkstack.type`) is still supported and is what the built-in plugins use. Reach for it when the parts need separate versions. To scaffold it, pass `--packages`.

```bash
# Single package (default) or the three-package trio
bunx create-checkstack-plugin@latest my-plugin
bunx create-checkstack-plugin@latest my-plugin --packages
```

Inside a monorepo checkout, `bun run create <name> --single` scaffolds the single-package form and `bun run create <name>` the trio. See [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/) and [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/#host-compatibility-checkstackengines) for the manifest in full.

## Common: metadata, access, routes and the contract

Everything the other two parts share is declared once in `src/common`, and the rest is derived from it.

### Metadata and labels

```ts
import { definePluginMetadata, defineMessages } from "@checkstack/common";

export const pluginMetadata = definePluginMetadata({
  pluginId: "widget",
  title: "Widgets",
});

// User-facing labels are `Text` = a plain string or a message reference.
export const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    widgets: "Widgets",
    create: "Create widget",
  },
});
```

Every user-facing `label`, `description` or `title` on a plugin definition (routes, settings pages, strategies, actions, capabilities, tour chapters) is `Text`: a plain English string, or a `MessageRef` from `defineMessages`. A reference carries a stable key (`widget.widgets`) plus the English default, so translations can be added later without changing any type. In 1.0 the host resolves every `Text` to its English text. In React code resolve a `Text` with `useText()` from `@checkstack/frontend-api`; in other code use `resolveText`.

### Access: one resource declaration

```ts
import { defineResource } from "@checkstack/common";

export const widgetResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Edit widgets" },
  },
});

export const widgetAccess = widgetResource.rules;
export const widgetResourceTypes = { widget: widgetResource.type };
```

`defineResource` derives the rule ids (`widget.widget.read`), the branded resource type team grants are keyed on, and, in the backend, the resolver and default capabilities. `labelPlural` is required, because no rule finds every English plural. Add an `operate` level between `read` and `manage` when the resource has an "act on it" tier. A rule that guards no team-scopable object (a settings page) is a standalone `defineAccessRule`. See [Capabilities and rule levels](/checkstack/developer-guide/backend/capabilities/) and [Teams](/checkstack/developer-guide/backend/teams/).

### Routes carry their place in the navigation

```ts
import { createRoutes, IaNodes } from "@checkstack/common";

export const widgetRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.explore,
        label: messages.widgets,
        icon: "Boxes",
      },
    },
    detail: {
      path: "/:widgetId",
      ia: { parentRoute: "home", label: "Widget" },
    },
  },
});
```

Every route declares `ia` (the type requires it): `{ parent, label, icon }` for a page users open on their own, `{ parentRoute, label }` for a detail or create page, or `{ exempt }` for a public or sign-in page. The sidebar, breadcrumbs, active state and command palette are derived from it, so a route carries no label, group or icon anywhere else. Third-party plugins mount at `/<pluginId>`; only core plugins own the flat nouns such as `/systems`. Build links with `resolveRoute(widgetRoutes.routes.detail, { widgetId })`, never a hard-coded path. When you rename a path, keep the old one working with `legacy: [...]` on the route. See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) and [Routing](/checkstack/developer-guide/frontend/routing/).

### The contract

```ts
import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";

export const widgetContract = {
  listWidgets: proc({
    userType: "user",
    access: [widgetAccess.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List widgets, newest first." },
    ai: {
      effect: "read",
      description: "List widgets, newest first. Use limit and offset to page.",
    },
  })
    .input(z.object({ limit: z.number().int().min(1).max(200).default(50) }))
    .output(z.array(WidgetSchema)),

  deleteWidget: proc({
    userType: "user",
    access: [widgetAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
    docs: { summary: "Delete a widget." },
    ai: {
      effect: "destructive",
      description: "Permanently delete a widget. Find the id with {{tool:widget.listWidgets}}.",
    },
  })
    .input(z.object({ id: z.string().min(1).max(64) }))
    .output(z.void()),
};

export const WidgetApi = createClientDefinition({ plugin: pluginMetadata, contract: widgetContract });
```

`docs` and `ai` are required by type on every `user`, `public` and `authenticated` procedure. A rule that comes from `defineResource` also needs an `instanceAccess` mode, again by type. The mode decides how team grants apply:

| Mode | Use it for |
| --- | --- |
| `{ by: "id", idParam }` | One resource, authorized against the caller's grant on that id |
| `{ by: "listFilter" }` | A list or search; the caller's readable scope filters the query before limit and offset |
| `{ by: "create", teamIdParam, idField }` | A create; the owning team's grant is written for the new id |
| `{ by: "parent", type, idParam }` | An object created or changed "for" a parent resource such as a system |
| `{ by: "bulk", idsParam }` | A bulk write over an id array; the handler mutates only the authorized ids |
| `{ by: "type" }` | A utility endpoint a team-scoped manager still needs |
| `{ by: "global" }` | Deliberately not team-scoped; only the global rule decides |

Every string and array in a procedure input must be bounded (`.max()`), and an id is `ResourceIdSchema` (a non-empty string of at most 255 characters) from `@checkstack/common`. The platform audits both when your plugin boots in development and test, and `doctor` reports them.

`record`, `parentRecord` and `object` cover keyed reads and generic relation endpoints. Pick the mode deliberately: `global` locks out team-scoped users. The full reference, with the access checks that guard it, is [Teams](/checkstack/developer-guide/backend/teams/).

An update procedure takes `partialUpdate(CreateSchema)`, never `CreateSchema.partial()`: with `.partial()` a field that has a default is reset when the caller leaves it out. `mergePartialUpdate` applies the input to the stored value. See [Common plugins](/checkstack/developer-guide/common/plugins/).

### Settings

A set of settings is declared once as `defineSettings` in `*-common`. It emits the get and update procedures (with `meta.ai`, redacted reads and the access rule) and the stored shape. The settings page is a `defineSettingsPage` descriptor, and its routes are synthesized from it:

```ts
import {
  createRoutes,
  defineSettings,
  defineSettingsPage,
  mergeRoutes,
  settingsRouteMap,
} from "@checkstack/common";

// `widgetSettingsRule` is a standalone `defineAccessRule` (a settings page
// guards no team-scopable object). Spread `widgetSettings.procedures` into
// `widgetContract` so the get and update procedures exist.
export const widgetSettings = defineSettings({
  id: "widget",
  version: 1,
  schema: z.object({ enabled: z.boolean().default(true) }),
  default: { enabled: true },
  access: widgetSettingsRule,
  names: { get: "getWidgetSettings", update: "setWidgetSettings" },
  ai: {
    get: "Get the widget settings.",
    update: "Change the widget settings. Only the fields you pass change.",
  },
});

export const widgetSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "widgets",
  group: "platform",
  label: messages.widgets,
  description: "Control how widgets behave.",
  icon: "Boxes",
  sections: [
    { id: "general", label: "General", gate: { procedure: widgetContract.setWidgetSettings } },
  ],
});

// Combine the settings routes with the plugin's other routes.
export const widgetRoutes = mergeRoutes(
  createRoutes({
    plugin: pluginMetadata,
    routes: { /* home, detail, ... */ },
  }),
  settingsRouteMap(widgetSettingsPage),
);
```

Configuration lives under Settings, one page per descriptor, in the audience section that fits (`personal`, `organization`, `platform`). Never hand-write a settings `RouteSpec`. A settings section shows only what the caller can change, so its gate names the procedure that writes. See [Plugin settings](/checkstack/developer-guide/backend/settings/) and [Settings pages](/checkstack/developer-guide/frontend/settings/).

## Backend registration

A backend plugin is `createBackendPlugin` with a `register(env)` that declares everything and one `registerInit` whose `init` builds services and contributes to extension points. There is no second phase to hold state in module-level variables: `init` returns whatever `afterPluginsReady` needs and it arrives typed as `initResult`.

```ts
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { widgetResource, widgetSettings, pluginMetadata, widgetContract } from "../common";
import * as schema from "./schema";
import { createWidgetRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerResource({ resource: widgetResource });
    env.registerSettings({ definition: widgetSettings });

    env.registerInit({
      schema,
      deps: { rpc: coreServices.rpc, logger: coreServices.logger },
      init: async ({ database, rpc }) => {
        rpc.registerRouter({ router: createWidgetRouter({ database }), contract: widgetContract });
      },
    });
  },
});
```

Each helper replaces something you would otherwise write by hand:

- **`env.registerResource({ resource, inherits? })`** registers the rules, the team-access inheritance and (through the returned `registration.provide({ resolver, links })` in `init`) the name resolver Teams uses to show grants.
- **`registerInit({ clients })`** declares the other plugins you call over RPC, such as `{ catalog: CatalogApi, notifications: optional(NotificationApi) }`. The host initializes them first, hands you typed clients in `init` and `afterPluginsReady`, and tolerates an `optional` plugin being absent.
- **`env.getExtensionPoint(x)`** returns a handle already bound to your plugin, so `register(def)` takes one argument and never your metadata. Contributions made before the owner is up are buffered and replayed. See the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for every point and the plugin pages for examples.
- **`env.registerJob({ id, label, cron | intervalSeconds, run })`** runs once per tick across all pods. **`env.registerWorker({ id, label, payload, handler })`** parses each job with the `payload` zod schema and returns a typed `enqueue`; a job that does not match is failed without retries. `label` says what the job does in plain words ("Delete unused files") and is what the job list shows. Queue names, consumer groups and schedule keys are derived from your plugin id.
- **`env.registerSettings({ definition, onChange })`** implements the procedures of a `defineSettings` declaration. Read a value in a handler with `settings.get(def)` from `coreServices.settings`.
- **`env.onUserDeleted({ handler })`** cleans up after a deleted user in a transaction on your own schema.
- **`env.registerReadinessCheck({ name, label?, check })`** adds a probe to `/.checkstack/ready`, named after your plugin and removed when it is uninstalled. **`env.registerCleanup({ name, run })`** releases what you hold on uninstall and shutdown.

### The registration surface in 1.0

The plugin-facing contract is fixed for 1.0, so it is shaped to grow without breaking you:

- **One typed object per call.** Every `env` and `rpc` registration method takes a single object (`registerService({ ref, impl })`, `registerExtensionPoint({ ref, create })`, `rpc.registerRouter({ router, contract, version? })`, `rpc.registerHttpHandler({ handler, path?, maxBodyBytes? })`). A new option is a new optional property, never a new positional argument. `createExtensionPoint({ id, description?, since? })` follows the same rule.
- **Every plugin-facing helper takes one typed object**, not only registration. Rewrite these call sites when you upgrade:

  | Before | After |
  |--------|-------|
  | `emitHook(hook, payload)`, `context.emitHook(hook, payload)` | `emitHook({ hook, payload })` |
  | `onHook(hook, listener, options)` | `onHook({ hook, listener, options })` (`options.mode` is required) |
  | `eventBus.emit(hook, payload, meta)` | `eventBus.emit({ hook, payload, meta? })` (also `emitLocal`) |
  | `eventBus.subscribe(pluginId, hook, listener, options)` | `eventBus.subscribe({ hook, listener, options })` (no `pluginId`, `options.mode` is required) |
  | `settings.set(def, value)` | `settings.set({ def, value })` |
  | `withScopedTransaction(db, fn)` | `withScopedTransaction({ db, run })` |
  | `notFound("Item", { id })` | `notFound({ what: "Item", id })` |
  | `orThrow(value, "Item", { id })` | `orThrow({ value, what: "Item", id })` |
  | `rpcClientAs(applicationId)`, `rpcClientAsUser(userId)` | `rpcClientAs({ applicationId })`, `rpcClientAsUser({ userId })` |
  | `signalService.broadcast(signal, payload)` | `signalService.broadcast({ signal, payload })` |
  | `signalService.sendToUser(signal, userId, payload)` | `signalService.sendToUser({ signal, userId, payload })` (also `sendToUsers` with `userIds`, `sendToAuthorizedUsers` with `accessRule` and, for a payload about one object, `resourceId`) |
  | `worker.enqueue(data, { startDelay })`, `handler: async (data, job) => ...` | `worker.enqueue({ data, startDelay })`, `handler: async ({ data, job }) => ...` |
  | `findBlockingCidr(ip, denyCidrs)`, `new SsrfBlockedError(host, blockedIp, cidr)` | the same fields as one object |
  | `queue.enqueue(data, options)`, `queue.consume(consumer, options)`, `queue.scheduleRecurring(data, options)` | `queue.enqueue({ data, options })`, `queue.consume({ consumer, options })`, `queue.scheduleRecurring({ data, options })` |
  | `queue.cancelRecurring(jobId)`, `queue.getRecurringJobDetails(jobId)` | `queue.cancelRecurring({ jobId })`, `queue.getRecurringJobDetails({ jobId })` |
  | `cache.get(key)`, `cache.set(key, value, ttlMs)`, `cache.has(key)`, `cache.delete(key)`, `cache.deleteByPrefix(prefix)` | `cache.get({ key })`, `cache.set({ key, value, ttlMs })`, `cache.has({ key })`, `cache.delete({ key })`, `cache.deleteByPrefix({ prefix })` |
  | `scope.wrap(key, loader, { ttlMs })`, `scope.wrapMany(ids, options)`, `scope.invalidate(key)`, `scope.invalidatePrefix(prefix)`, `onError: (op, error) => ...` | `scope.wrap({ key, loader, ttlMs })`, `scope.wrapMany({ ids, keyFor, loader, ttlMs })`, `scope.invalidate({ key })`, `scope.invalidatePrefix({ prefix })`, `onError: ({ op, error }) => ...` |
  | `queueManager.setActiveBackend(pluginId, config)`, `cacheManager.setActiveBackend(pluginId, config)` | `setActiveBackend({ pluginId, config })` |
  | `plugin.createQueue(name, config, logger)`, `plugin.createProvider(config, logger)` | `createQueue({ name, config, logger })`, `createProvider({ config, logger })` |
  | `new UnrecoverableJobError(message, { cause })` | `new UnrecoverableJobError({ message, cause })` |

- **Queue and cache backends declare what they are.** `QueuePlugin.capabilities` (`distributed`, `persistent`, `recurring`, `delay`, `priority`) and `CachePlugin.capabilities` (`distributed`, `persistent`, `stats`, `listEntries`) are required, and the in-process backend declares `isDefault` (at most one, and its config must parse `{}`). The platform and the settings pages decide from these flags and never from a backend id; the ids `memory`, `bullmq` and `redis` stay because the stored configuration names them. `CacheProvider.close?()` replaces the `"stop" in provider` duck typing, `Queue.testConnection()` returns a `ConnectionTestOutcome` (was a promise that throws), `CacheProvider.testConnection?()` is new, and a backend plugin must declare `contributes: [queueBackendExtensionPoint]` / `[cacheBackendExtensionPoint]` or its boot fails. The queue and cache RPC `getPlugins` answers `label` instead of `displayName` plus `capabilities` and `isDefault`. See the [queue system](/checkstack/developer-guide/backend/queue-system/) and [cache system](/checkstack/developer-guide/backend/cache-system/) guides.

- **A hook subscription names its mode.** `broadcast` is no longer the default for `onHook`, `eventBus.subscribe` and `onEntityChanged` (`delivery`): choose `work-queue` for everything that writes or calls out. A subscription that fails, for example because two use the same `workerGroup`, stops the boot. See [Subscribe and choose a mode](/checkstack/developer-guide/backend/hooks/#subscribe-and-choose-a-mode).
- **Work-queue listeners and workers are really retried now, on every queue backend.** Before 1.0 the BullMQ backend ran a failing one once, and gave each event to one of several subscribers. Handlers must be idempotent: `meta.eventId` and `job.id` stay the same for every delivery.
- **Workers and work-queue listeners say how old their work may be.** `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for what tells somebody or starts something and `"never"` for cleanups. See [Old jobs](/checkstack/developer-guide/backend/queue-system/#old-jobs).
- **`queue.consume` returns a subscription** with `close()`, and a `Queue` implementation needs `movePending` and `importPending`. Priorities are integers from 0 to 1000. A queue backend proves the contract with `describeQueueContract` from `@checkstack/test-utils-backend`. See [Write a queue backend](/checkstack/developer-guide/backend/queue-system/#write-a-queue-backend).
- **A trigger's `setup` teardown gets a `reason`.** With `"shutdown"` only this instance stops: leave shared schedules alone. With `"removed"` the automation no longer uses the trigger.
- **`coreServices.eventBus` is bound to your plugin.** It no longer takes your plugin id, and every subscription made through it is removed when the plugin is uninstalled, like `onHook`. The unbound bus is `hostServices.eventBus` for the platform plugins that ship with the host.
- **User-visible labels are `Text`.** `registerReadinessCheck` accepts a `label` next to its stable `name`; `PluginResourceKind.label`, `VerificationIssueResult.message` and an integration provider's `documentation.setupGuide` are `Text`, so resolve them with `resolveText` before showing them.
- **An integration provider always declares `config`.** `IntegrationProvider` extends the shared `RegistryDefinition` with no `Omit` hack: a provider without connection settings no longer exists, and the provider list no longer carries `hasConnectionSchema`.
- **`register` may be `async`.** The loader awaits it before it orders plugins, so a plugin can read a file or a lazily imported module while it declares itself.
- **A command palette entry has a `gate`.** `requiredAccessRules` is gone: give the command the gate of the page it opens, and people with a team role see it too. See the [command palette](/checkstack/developer-guide/backend/command-palette/).
- **A problem's `clear` report needs no `severity`.** The problem keeps the one of its last bad report.
- **zod is not re-exported.** `import { z } from "zod"` and list `zod` in `dependencies`. Importing `z` from `@checkstack/backend-api` no longer compiles.
- **`coreServices.fetch` takes no URL.** Its bare `fetch(url)` added your service token to a request to any host, so it is gone; `forPlugin(pluginId)` stays. `coreServices.auth.getCredentials()` is gone for the same reason. Call an external API with `outboundNetworkRef` (see [Services and calls between plugins](/checkstack/developer-guide/backend/services/#call-an-external-http-api)).
- **Secrets are protected at any depth.** `secret()` may sit in nested objects, arrays, records and unions; every read removes it and a save that leaves it blank keeps it. An array item that holds a secret needs an `id` field if people may edit it without entering the secret again. `mergeSecretFields` is `mergeConfigSecrets`, `listPopulatedSecretKeys` is `storedSecretFieldsOf` (it returns dotted paths) and `mergeStoredSecrets` is `mergeConfigSecrets`, all in `@checkstack/backend-api`. `secretFieldNames` of `@checkstack/common` is `topLevelSecretFields`, which refuses a nested secret.
- **`previousPluginIds` works.** A renamed plugin keeps its schema, settings and grants (see [Rename a plugin](/checkstack/developer-guide/backend/drizzle-schema/#rename-a-plugin)).
- **A curated root.** `@checkstack/backend-api` holds what a plugin needs. Host wiring (and the privileged `hostServices`) is in `@checkstack/backend-api/host`, script execution in `@checkstack/backend-api/sandbox`. A domain plugin never imports `/host`; if you think you need to, the platform plugin that owns the capability is missing an extension point (see [Host services](/checkstack/developer-guide/backend/services/#host-services)).
- **Duplicate ids throw.** A registry that is keyed by an id (pinned-artifact providers, public-host resolvers, strategies) rejects a second registration of the same id naming both plugins, and removes a plugin's entries when it is uninstalled.

### One word per concept

Every contract uses the same word for the same thing, in the backend and in the frontend. The table with the rules is on [Registries](/checkstack/developer-guide/backend/registries/#names). When you port code written against a release candidate, these are the changes the compiler reports. No stored id, no stored data and no API output changed with them.

| What you register | Before | 1.0 |
| --- | --- | --- |
| Any define or create helper (`defineResource`, `defineCapabilities`, `defineMessages`, `createRoutes`, `createClientDefinition`, `createSignal`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `defineHook`, ...) | the metadata, a plugin id or a full id, in different places | one object: `{ plugin: pluginMetadata, id: "<local id>", ... }` |
| `extensionScope` | `extensionScope(pluginMetadata)` | `extensionScope({ plugin: pluginMetadata })` |
| Name in a list | `displayName`, `name`, `title`, `kindLabel` | `label` |
| Own id | `sourceId`, `scope`, `view`, `dimension`, `dataSourceId`, `widgetId`, `visualizationId`, `targetTypeId`, `alertTypeId`, `kindId`, `localId`, `key` | `id` |
| Icon of a command or an alert type | `iconName` | `icon` |
| Position in a list | `priority`, `rank` (some with the highest first) | `order`, the lowest first |
| Search provider position | `priority: 100` (highest first, default 0) | `order: 0` (lowest first, default 100; commands use 20) |
| Which speech engine wins | `priority` | `precedence`, the highest wins |
| Featured check template | `featured` | `featuredOrder` |
| Connection check | `test`, `testDraft` | `testConnection` |
| Result of an action, a delivery or a parse | `success` | `ok` |
| Default secret backend | `capabilities.default` | `capabilities.isDefault` |
| Dashboard data source | `querySchema`, `queryVersion`, `queryMigrations` | `query: new Versioned({ ... })` |
| Dashboard visualization | `optionsSchema`, `optionsVersion`, `optionsMigrations` | `options: new Versioned({ ... })` |
| Satellite capability | `kind`, `payloadVersion`, `payloadSchema`, a `version` in every call | `id`, `payload: new Versioned({ ... })`; your methods see the current shape only |
| Alert type | `display: { title, description, iconName }` | `label`, `description`, `icon` |
| System page tab, card and settings section | `readGate`, a required `order` | `gate`, an optional `order` |
| AI exposure on a procedure | `ai: { name, title }` | `ai: { id, label }` |
| Check templates for another strategy | `registerTemplates(...)` | `register(...)` |

- **Write the local id.** `register({ id: "nats", ... })` is stored as `<your plugin id>.nats` on every extension point. An id that already starts with your own plugin id is taken as it is; any other id with a dot is refused. See [How to write an id](/checkstack/developer-guide/backend/registries/#how-to-write-an-id).
- **The argument is the definition.** `aiToolExtensionPoint`, `aiScriptContextExtensionPoint` and `problemMuteSourceExtensionPoint` take it directly, not in a `{ tool }`, `{ context }` or `{ source }` wrapper, and `defineStorageAdapter` takes the adapter. `aliases` is a field of an AI tool.
- **`register` returns nothing.** `dispose()` and `unregister()` are gone: the host removes what a plugin contributed when the plugin leaves. The speech library still returns the handle that finds the installed files.
- **One home per name.** `Versioned`, `migrationChain`, `defineHook`, `secret`, `configString`, the assertion types and `Logger` are exported by `@checkstack/common` only, and `defineAutomationTemplate` by `@checkstack/automation-common` only.
- **Contracts have their own packages.** Import integration providers and `connectionStoreRef` from `@checkstack/integration-backend-api`, and `scriptPackageRootRef` from `@checkstack/script-packages-backend-api`. Depend on those, never on the matching `*-backend`.
- **The platform's own names are under `/host`.** Every `@checkstack/*` package now exports only what a plugin uses. What the platform needs for itself moved to the package's `/host` entry, such as `@checkstack/common/host`, `@checkstack/ui/host` or `@checkstack/automation-backend-api/host`, and helpers nobody used are gone. A plugin never imports `/host`. Run `checkstack-scripts compat`: it lists every name you import that the host no longer offers. The changelog of each package names what moved and what to use instead.
- **Renamed exports:** `triageIssuesExtensionPoint` is `triageIssueSourceExtensionPoint`, `triageTasksExtensionPoint` is `triageTaskSourceExtensionPoint`, `situationRelay` is `defineSituationRelay`, `systemHubChangeHook` is `defineSystemHubChangeHook`, `telemetryPushTokenInvalidatedHook` is `telemetryHooks.pushTokenInvalidated`, `createAlertTypeFactory(...)` is `defineAlertType`, `createDiagramExtensionFactory(...)` is `defineDiagramExtension`, and `ReadScope` and `readScopeOf` of `@checkstack/frontend-api` are `ReadCoverage` and `coverageOf`.
- **A strategy can bring its own group.** When no `StrategyCategory` fits, set `category: "<pluginId>.<id>"` and `categoryLabel`.

### Ids, services and the platform's packages

An installed plugin now runs on the platform's own copy of `@checkstack/*`, `zod`, `drizzle-orm` and `@orpc/*`, and everything it names carries its plugin id. Every error has a code that [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/) explains.

- **Rebuild and pack again** with `bun run pack`, and never ship a `node_modules` folder. Declare ranges for the shared packages that include the platform's versions.
- **Ids are checked where you write them.** `definePluginMetadata`, `defineHook`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `createApiRef`, `defineFieldKind` and `defineOptionsResolver` take your plugin and a local id, and throw on an id that is not lowercase or camelCase.
- **A service or extension point you offer starts with your plugin id**, and a service has one provider. The same holds for queue and cache backends (`acme-nats.nats`, no longer `nats`), speech library entries, AI script contexts, display-name namespaces and top-level HTTP segments (`<pluginId>-...`).
- **Offer from `register`, contribute from `init`.** `registerExtensionPoint` after `register()` returned is an error now.
- **`env.registerRouter`, `os` and `baseContractBuilder` are gone.** Use `rpc.registerRouter` with a router from `implementContract`; any other router is refused. A second router for the same version is an error.
- **A resource your contract team-scopes must be registered** with `env.registerResource`. A plugin that forgot it no longer starts.
- **Handle `reason: "upgrade"`** in `registerCleanup` and `pluginDeregistering`: another version of your plugin takes over, so stop what runs in this process and keep shared data. See [Upgrading and downgrading](/checkstack/developer-guide/architecture/plugin-distribution/#upgrading-and-downgrading).
- **You emit only your own hooks**, and a hook payload schema may not transform to another type.
- **A collector's `execute` may destructure only what it uses.** `register` infers the client and config types; `CollectorExecuteParams<TConfig, TClient>` types the parameter when you need a name for it.

Own metrics take one object per call: `getPlatformMeter().createCounter({ name, description, unit })`, then `counter.add({ value: 1, attributes })` or `histogram.record({ value, attributes })`. See [Observability](/checkstack/developer-guide/backend/observability/).

### Secret backends, storage adapters and pinned artifacts

- **Secret backends** are `RegistryDefinition`s from `@checkstack/secrets-backend-api` (the extension point and the types moved there from `@checkstack/secrets-backend`; `secrets-backend-local` and `secrets-backend-vault` moved to `plugins/`, same package names). There is no `config`: a backend that needs settings declares them as `connection`, writability is declared (`capabilities.write`, never inferred from `set` / `delete`), the default backend declares `capabilities.isDefault`, `list({ cursor, limit })` is paginated and `get` returns `{ value, version?, expiresAt? }`. The id is `<pluginId>.<id>` (`secrets-backend-local.local`); the stored choice is migrated.
- **`secrets.secret.changed`**: `change` is `created`, `rotated` or `deleted` today and can grow. Ignore a kind you do not know.
- **Storage adapters** are `RegistryDefinition`s too: `displayName` is `label`, `configSchema` is `config: new Versioned(...)`, `connect` may be async, `StorageBackend.close()` releases a connection, the adapter id is `<pluginId>.<id>` and the default adapter of a size class declares `capabilities.defaultFor`. `defineStorageAdapter` is the only way to build a registrable adapter.
- **Storage namespaces** belong to the plugin that registers them (the storage service is bound to the caller): the id must be the plugin id or start with `<pluginId>-`. `listReferenced` receives `({ signal, namespace })`.
- **Pinned artifacts**: `registerPinnedArtifacts` is `register`, and `unregisterPinnedArtifacts` is gone (a provider leaves with its plugin); the registry implementation lives in `@checkstack/outbound-proxy-backend`.

### Routers

Implement a contract with `implementContract`. It returns the builder with the correlation and authorization middleware already applied, so a handler cannot run for a caller the contract does not admit, and a missing middleware is not a mistake you can make.

```ts
import {
  type ContractRouter,
  type SafeDatabase,
  implementContract,
  readScopeOf,
  readScopeSql,
} from "@checkstack/backend-api";
import { widgetContract } from "../common";
import type * as schema from "./schema";
import { widgets } from "./schema";

const os = implementContract(widgetContract);

export function createWidgetRouter({
  database,
}: {
  database: SafeDatabase<typeof schema>;
}): ContractRouter<typeof widgetContract> {
  return os.router({
    listWidgets: os.listWidgets.handler(async ({ input, context }) => {
      // `listFilter`: apply the caller's scope IN the query, so pages and
      // totals count only the widgets they may read.
      const scope = readScopeOf({ context });
      return await database
        .select()
        .from(widgets)
        .where(readScopeSql({ scope, column: widgets.id }))
        .limit(input.limit);
    }),
    // ...
  });
}
```

Annotate the return type with `ContractRouter<typeof contract>`, as above, so the emitted declaration stays portable. Authorization a mode cannot express stays in the handler and needs a behavioral test per kind of caller (see [Testing](#testing)).

### The signed-in user

`RealUser` (`context.user` of a signed-in person) lists every field it has: `id`, `email`, `name`, `accessRules`, `roles`, `teamIds` and `credential`. It has no index signature any more, so a misspelled field no longer compiles, and other columns of the user record are not on it. `credential` is set when a personal access token or an OAuth token signed the request in; check it before you let a request create another credential:

```ts
if (user.credential) {
  throw new ORPCError("FORBIDDEN", { message: "Do this in the app, not with a token." });
}
```

### Contract versions and snapshots

Each plugin contract has its own version (default `1`), served at `/api/<pluginId>/v1/...` with the unversioned paths as a permanent alias of v1. Set `apiVersion` on the plugin metadata to change the current version, and register a second router with `rpc.registerRouter({ router, contract, version: 2 })` next to the old one. Never edit a released version: add a field only as optional, and ship a breaking change as a new version. Details and the `deprecated` marker are on [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/).

Database migrations are managed with Drizzle and are append-only. `bun run generate` (`checkstack-migrate-generate`) writes the next migration from `schema.ts`; never edit an applied one. See [Drizzle schema](/checkstack/developer-guide/backend/drizzle-schema/).

### Auth strategies

An `AuthStrategy` is now a `RegistryDefinition` from the new package `@checkstack/auth-backend-api`, and `@checkstack/auth-backend` exports no extension point or helper any more. Move your imports (`authStrategyExtensionPoint`, `linkCodeChannelExtensionPoint`, `linkPendingResponse`, `redirectToAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`) to `@checkstack/auth-backend-api` and replace the `@checkstack/auth-backend` dependency in your `package.json`. `AuthStrategy` and `AuthStrategySetupUrl` left `@checkstack/backend-api`.

- `displayName` is `label` (a `Text`); `configVersion`, `configSchema` and `migrations` fold into `config: new Versioned({ version, schema, migrations })`.
- Declare `kind: "local-credential" | "oauth" | "external"`. An `oauth` strategy declares `oauth: { protocol: "generic", describe }` for any OAuth or OIDC provider, without a core edit. An `external` strategy keeps its `clientFlow`; the `credential` flow is gone, a password method is `kind: "local-credential"`. `defaultEnabled` replaces the platform's hard-coded "credential is on by default".
- `adminInstructions` and field labels are `Text`; `setupUrls({ baseUrl })` is `setup({ baseUrl })` returning `{ urls, instructions? }` (it may be async). New optional `onConfigChanged` and `dispose`.
- A strategy id is stored as `<pluginId>.<id>` (write the local id); the four built-in ids keep working and are reserved for their own plugins. `upsertExternalUser` refuses a `providerId` the calling plugin did not register.
- `redirectToAuthError`, `buildAuthErrorUrl` and `encodeAuthError` take one object argument (`{ message, frontendUrl? }`).
- `LinkCodeChannelProvider` needs an `id`; its channels declare `requiresVerifiedEmail` instead of relying on `kind: "email"`; a failed delivery returns `{ ok: false, code, message? }`.
- The `auth.config.reload-requested` hook is internal and no longer exported; `auth.personal-access-token.changed` moved to `authAuditHooks` in `@checkstack/auth-common`.
- The strategy DTOs of `auth.getStrategies` and `auth.getEnabledStrategies` serve the shared registry fields: `displayName` is `label`, and `kind` is added.

`upsertExternalUser` no longer takes `linkExistingAccountsByEmail` and never links an identity to an existing user by email: it creates an admin-approved link request and fails with `FORBIDDEN`. To let users connect your strategy from their profile, set `supportsLinkIntent: true` on the `AuthStrategy`, accept a `linkIntent` (query parameter for a redirect flow, body field for a form flow), pass it to `upsertExternalUser`, and skip creating a session when it is present. Pass `emailIsPlaceholder: true` when you synthesize an email. See [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/#supporting-connect).

The output of `upsertExternalUser` is a union on `outcome`: `"signed-in"` (with `userId`, `created`, `linked`) or `"link-pending"` (with `linkFlowToken`). A pending link request no longer throws. Answer it with `linkPendingResponse({ linkFlowToken, baseUrl })` from `@checkstack/auth-backend-api`, which redirects to the waiting page with the link-flow cookie so the account owner can approve with a code, and never create a session for it. A denied request still fails with `FORBIDDEN`.

## Frontend registration

A frontend plugin is `createFrontendPlugin` with a list of routes, each with a lazy `load` and ONE `gate`:

```tsx
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { widgetRoutes, pluginMetadata, WidgetApi } from "../common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: widgetRoutes.routes.home,
      load: () =>
        import("./components/WidgetListPage").then((m) => ({
          default: m.WidgetListPage,
        })),
      gate: { procedure: WidgetApi.contract.listWidgets },
    },
  ],
});
```

- **One `gate` per route.** A `Gate` is serializable data: `{ procedure }`, `{ anyRule }`, `{ signedIn }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`, and `{ all }` or `{ any }` to combine them. The same gate guards the route, shows its sidebar entry and its command palette result, so they cannot disagree. Gate on the procedure the page calls: `{ procedure }` derives the rule and the team capability from the contract, so a team-scoped user is let in exactly when the backend will let them in. There is no `accessRule`, `manageCapability` or `isVisible` function. See [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/).
- **Navigation comes from `ia`** in your `*-common` routes. A frontend route spec adds no label, icon or menu entry.
- **Settings pages** register the descriptor and its page body under `settings: { pages: [{ descriptor, sectionLayout, load }] }`. There is no `routes` entry for them.
- **Slots** are filled with `ext.slot(Slot, { id, component })` from an `extensionScope({ pluginId })`, which prefixes your ids. `defineMetadataExtension`, `defineHeadless` and `defineDashboardWidget` cover slots that need no component or a dashboard card. A slot mounted per list row declares a `contextKey` when it is created. See [Frontend extension points](/checkstack/developer-guide/frontend/extension-points/).
- **`pluginRegistry` is read-only.** The host registers and removes plugins, their display names and their mention providers. Declare them on `createFrontendPlugin`.
- **`setMentionSearch` and `setMentionResolve` take one object** with your own declaration: `setMentionSearch({ mention, search })`. A plugin can no longer replace the search of another plugin's mentions.
- **`jsonSchemaToTypeScript` is in `@checkstack/ui/type-definitions`.** The entries under `@checkstack/ui/src/...` are gone.
- **`useInitOnceForKey` takes one object:** `useInitOnceForKey({ value, key, onInit })`.
- **`<Tip>` and `<TipBanner>` require a `gate`.** Name the procedure of what the tip suggests, or `{ open: "<why everybody may see it>" }`.
- **Times and durations** come from one formatter each: `formatRelativeTime(date)` for "5 min ago" (`{ style: "long" }` in a sentence) and `formatDuration` for a length of time. `formatCompactAgo` and `formatCompactSpan` are gone. `InstanceScopeBanner` takes `{ scope, subject }`. See [Theming and UI](/checkstack/developer-guide/frontend/theming/).
- **Other fields** are optional and plain: `redirects` for query-aware old URLs, `mentions`, and `apis` (omit it when you provide none). An entry of `apis` is `defineApi({ ref, factory })` instead of a raw object, so a factory that returns another type than its ref promises no longer compiles.

- **Reads and writes have Checkstack's own options and results.** The plugin client takes no option of TanStack Query any more, and `useQueryClient`, `QueryClient`, `QueryClientProvider` and `AppQueryClient` are gone from `@checkstack/frontend-api`:

| Before | Now |
|--------|-----|
| `{ placeholderData: keepPreviousData }` | `{ keepPrevious: true }` |
| `{ refetchInterval: (query) => query.state.data ... }` | `{ refetchInterval: (data) => data ... }` |
| `{ meta: signalScopeMeta }` | `{ signalScope: "plugin" }` |
| `{ retry: 3 }` | nothing: the app owns the retry policy. `retry: false` reports the first failure |
| `queryClient.invalidateQueries({ queryKey: [["catalog"]] })` | `const refreshPlugin = usePluginQueryInvalidation()`, then `refreshPlugin(CatalogApi)` |
| `queryClient.setQueryData(...)` for an optimistic update | `client.getX.useCachedRead(input)` with `patch` and `invalidate` |

- **Every picker uses `null` for "nothing selected"**, both in `value` and in the callback: `ResourcePicker`, `ScopedResourcePicker`, `DateTimePicker`, `ConnectorTypePicker` and the wall-link picker slots used `undefined`. Keep the selection in `useState<string | null>(null)`, and send `value ?? undefined` for an optional field.
- **`Badge` is always a `span`**, so it is valid inside a paragraph. Drop its `as` prop.
- **UI kit props are Checkstack's own types** too: `Dialog`, `Sheet`, `Popover`, `Select` and `Accordion` take the same common props as before, and no longer those of the library behind them. Import a prop type such as `DialogProps` or `SelectProps` from `@checkstack/ui`.
- **UI kit props use one word per thing**: see [Names of the UI kit](#names-of-the-ui-kit).

See [Query invalidation](/checkstack/developer-guide/frontend/query-invalidation/) and [Optimistic updates](/checkstack/developer-guide/frontend/optimistic-updates/).

In components, `usePluginClient(WidgetApi)` gives a typed client. Queries and mutations invalidate your own plugin's queries on success, and a mutation can report its outcome with `useMutation({ toast: { ok, fail } })`. A delete confirmation is `const { confirmDelete } = useConfirm()` and `if (await confirmDelete({ type, name, loses })) ...`. See [Frontend plugins](/checkstack/developer-guide/frontend/plugins/).

### Names of the UI kit

The compiler reports almost all of these. It does not report an old `aria-label` on a kit control such as `Toggle`, because TypeScript accepts any attribute with a hyphen, so search for those by hand. The rules are on [The UI kit](/checkstack/developer-guide/frontend/ui-kit/#names-of-props).

| Topic | Before | 1.0 |
| --- | --- | --- |
| Name only a screen reader reads | `label` (`ClickableCard`, `HoverFlyout`, `ListView`, `LocaleTabs`, `MenuList`, `ProgressBar`, `SchemaViewer`, `SectionCardSkeletonRows`, `TableScroller`, `VirtualList`, `ChartNoData`), `srLabel` (`NoValue`), `accessibleLabel` (`StepBadgeDescription`), `scrollLabel` (`Table`) | `ariaLabel`, on `Table` `scrollAriaLabel` |
| ARIA props of the kit's own controls (`Toggle`, `NumberInput`, `DurationInput`, `ResourcePicker`, `TemplateValueInput`, `SectionCardRow`, `Spinner`) | `aria-label`, `aria-labelledby`, `aria-describedby` | `ariaLabel`, `ariaLabelledBy`, `ariaDescribedBy` |
| What a copy button copies | `label` (`CopyButton`, `CopyableValue`, `useCopyToClipboard`), `copyLabel` (`CodeBlock`) | `noun`, on `CodeBlock` `copyNoun` |
| A value goes out | `onChange` (`NumberInput`, `DurationInput`, `TimeOfDayInput`, `DateTimePicker`, `SuggestInput`, `ColorPicker`, `MarkdownEditor`, `CodeEditor`, `TemplateValueInput`, `ResourcePicker`, `KeyValueEditor`, `SecretEnvEditor`, `ContextSampleEditor`, `LocaleTabs`, `DynamicForm`, `SchemaForm`, `SchemaFormSections`, `MultiTypeEditorField`), `onSelect` (`ConnectorTypePicker`) | `onValueChange` |
| `ConnectorTypePicker`, the "Change" button | `onChange` | `onChangeClick` |
| `Tabs` | `activeTab`, `onTabChange` | `value`, `onValueChange` |
| `DateRangeFilter` | `onCustomChange` | `onCustomValueChange` |
| `Stepper`, `useStepList`, `ListSelection`, `StatTile` | `onStepSelect`, `onChange`, `onChange`, `onToggleExpand()` | `onActiveStepChange`, `onStepsChange`, `onSelectedChange`, `onExpandedChange(expanded)` |
| How many can be picked: `SegmentedControl` | `allowDeselect`, `multiple` | `mode="optional"`, `mode="multiple"` |
| `OptionCardGroup` | `mode="toggle"` with `values`, `onValuesChange` | `mode="multiple"` with `value`, `onValueChange` |
| `Accordion` | `type="single" collapsible`, `type="multiple"` | `mode="optional"`, `mode="multiple"` |
| `ResourcePicker`, `ScopedResourcePicker` | `multiple` | `mode="multiple"` |
| Nothing selected or entered (`Select`, `RadioGroup`, `OptionCardGroup`, `Accordion`, `NumberInput`, `DurationInput`, `TimeOfDayInput`) | `""` or `undefined` | `null` |
| An action runs | `isLoading` (`ConfirmationModal`), `saving` (`SchemaForm`, `SettingsForm`, `EditorSaveBar`), `busy` (`LinksEditor`), `running` (`ResultViewer`) | `pending` |
| `ConfirmationModal` | `isOpen`, `onClose`, `message`, `confirmText`, `cancelText`, `loadingText`, `variant` | `open`, `onOpenChange`, `description`, `confirmLabel`, `cancelLabel`, `pendingLabel`, `tone` |
| `useConfirm()` options | `runningLabel`, `variant` | `pendingLabel`, `tone` |
| `ShownOnceDialog` | `onClose` | `onOpenChange(open)` |
| Color by meaning: `Alert`, `Toast`, `useToast().show`, terminal entries | `variant` | `tone` |
| Tone words | `default`, `primary`; `ok`; `warn`, `degraded`; `down`, `error`, `destructive`; `unknown` | `neutral`; `success`; `warning`; `danger`; `muted` |
| `StatTile` delta, and its helper | `sentiment: "good"`, `deltaSentiment` | `tone: "success"`, `deltaTone` |
| Tone types | `AlertVariant`, `ChipTone`, `ProgressTone`, `SparklineTone`, `StatTileTone`, `ChartTooltipTone` | `Tone` |
| Not a tone | `Panel tone`, `Subheading tone`, `SectionCardMessage tone` | `surface`, `variant`, `kind` |
| Middle size | `size="default"`, `size="base"` | `size="md"` |
| `NumberInput` height | `size` | `controlSize` |
| Heading level | `Subheading level={3}`, `CardTitle as="h2"` | `headingLevel={3}`, `headingLevel={2}` |
| Import paths | `@checkstack/ui/src/vite-monaco`, `@checkstack/ui/src/components/CodeEditor/generateTypeDefinitions`, `@checkstack/ui/src/fonts.css`, `@checkstack/ui/src/themes.css` | `@checkstack/ui/host/vite-monaco` (for the platform only), `/type-definitions`, `/fonts.css`, `/themes.css` |

```tsx
// Before
<Toggle checked={on} onCheckedChange={setOn} aria-label="Send alerts" />
<NumberInput value={retries} onChange={setRetries} size="sm" />
<Alert variant="error">Could not save.</Alert>

// 1.0
<Toggle checked={on} onCheckedChange={setOn} ariaLabel="Send alerts" />
<NumberInput value={retries} onValueChange={setRetries} controlSize="sm" />
<Alert tone="danger">Could not save.</Alert>
```

### Federation helper

The frontend part is built as a Module Federation remote, and the host shares one copy of React, the router, the query client and the framework API with it. Your `vite.config.ts` is one line:

```ts
import { defineFederationRemote } from "@checkstack/frontend-api/federation";

export default defineFederationRemote({ entry: "./src/frontend/index.tsx" });
```

The shared set is single-sourced with the host, so there is nothing to keep in sync. `doctor` fails a config that does not build through `defineFederationRemote`. See [Frontend plugin federation](/checkstack/developer-guide/frontend/plugin-federation/).

## AI parity

Anything a user can see or change in the UI, an AI agent (the built-in assistant and external MCP clients) must be able to do with the same permissions and validation. In practice:

1. Every procedure declares `meta.ai`: `{ effect, description }` for a read, mutate or destructive procedure, `{ handTool }` when a cross-procedure workflow covers it, or a deliberate `{ exclude: "reason" }`. A `mutate` or `destructive` effect generates the mutation tool, its dry run and its confirm card from the procedure itself.
2. Descriptions use the words a user would search for, and name the discovery tools with `{{tool:<plugin>.<name>}}` placeholders.
3. A pluggable surface lists what is available on this instance through a read tool instead of prose. Contribute a guidance section through `aiGuidanceExtensionPoint` to say how to do the task well.
4. Something non-trivial to create goes through a `mutate` tool whose dry run validates the whole draft and returns every issue at once, so the user confirms on a card. Editing uses the same tool with a before and after diff.

`checkstack-scripts doctor` fails a procedure without `meta.ai` or `docs`. See [Registering AI tools](/checkstack/developer-guide/ai/registering-tools/) and [Propose and apply](/checkstack/developer-guide/ai/propose-apply/).

## Testing

A scaffolded plugin ships a real test for each part, and each one runs the production code path rather than a mock of it.

- **Backend.** `createTestPlugin({ plugin })` from `@checkstack/test-utils-backend` runs your real `register()` and `init()` against fake core services. `callRouter` and `callRouterError` call a procedure through the real middleware chain as a principal you pick (`userPrincipal`, `teamPrincipal`, `adminPrincipal`, `anonymousPrincipal`, `servicePrincipal`), which is how you pin the allow and deny verdict of each kind of caller.

```ts
import { createTestPlugin, callRouterError, userPrincipal } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin: widgetBackend });
await t.init();
const router = t.routerAt<ReturnType<typeof createWidgetRouter>>();

const error = await callRouterError({
  procedure: router.listWidgets,
  input: { limit: 10 },
  as: userPrincipal({ id: "nobody", rules: [] }),
});
expect(error).toMatchObject({ code: "FORBIDDEN" });
```

- **Frontend.** `renderPlugin({ plugin, route, as, apis })` from `@checkstack/test-utils-frontend` mounts a route the way the shell does (real query layer, router, gate evaluation, toasts) and answers the procedures you mock with `mockApi(WidgetApi, { ... })`. Pick the viewer with `as: adminPersona()`, `userPersona(...)`, `teamPersona(...)` or `guestPersona()`.
- **Gate matrix.** `expectGateMatrix({ plugin, expected, nav })` evaluates every route's gate for each persona without a browser and prints the whole matrix when one changes. The scaffold keeps the expectation in `src/frontend/route-audiences.ts`.
- **Playwright personas.** `e2e/personas.e2e.ts` imports `test`, `asPersona` and `expectRoutePersonas` from `@checkstack/test-utils-frontend/playwright` and checks the same `routeAudiences` object against a running dev server, with each persona a real seeded user. `bun run test:e2e` runs it.

See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/) and [Frontend testing](/checkstack/developer-guide/testing/frontend-testing/).

## Tooling

| Tool | What it does |
| --- | --- |
| `checkstack-dev` | Runs the whole platform with your plugin next to it. `--as admin\|editor\|viewer\|guest` runs as a seeded persona through the production auth path, and you can switch persona live from the badge in the page. With no database configured it starts an embedded Postgres; `--embedded-db` forces it and `--db-url` points elsewhere. |
| `checkstack-scripts doctor` | Audits the plugin: manifest, layering, `checkstack.engines`, shared dependencies, plugin id, metadata, AI exposure, API docs, input bounds, IA placement, gate capabilities and config bounds. See [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/). |
| `checkstack-scripts compat` | Checks that the `@checkstack/*` symbols you import still exist in the installed host (each host package ships an `exports-snapshot.json`). `--against <dir>` checks another host version, `--strict` fails on a package without a snapshot. Run it in CI. |
| `checkstack-scripts plugin-pack` | Runs `doctor`, typechecks and lints, builds the frontend remote and packs one `.tgz` to publish to npm or install from the plugin manager. `--validate-only` stops after the audit and `--skip-checks` skips the typecheck and lint when CI already ran them. (`--bundle` is for the three-package form only.) |

Run `doctor` and `compat` before you publish, and again when you move to a newer host release. A plugin that passes `doctor` is safe to pack.

## Where to go next

- The extension points and slots you can contribute to: [Extension catalog](/checkstack/developer-guide/reference/extension-catalog/).
- Develop against a live host from your own repo: [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/).
- Contribute your first plugin from scaffold to published: [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/) and [How to contribute](/checkstack/developer-guide/reference/how-to-contribute/).
- Backend and frontend structure in depth: [Backend plugins](/checkstack/developer-guide/backend/plugins/) and [Frontend plugins](/checkstack/developer-guide/frontend/plugins/).
