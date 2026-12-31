---
title: "Registries and extension points"
description: "The one definition shape every registry takes, single-owner extension points, contributor-attributed errors and how to list what is registered."
---

Every registry that plugins contribute to takes the same definition shape, every extension point has one verb (`register`), and every extension point reports who contributed what.

| Registry | Extension point id | Definition |
| --- | --- | --- |
| Queue backends | `queue.backend` | `QueuePlugin` |
| Cache backends | `cache.backend` | `CachePlugin` |
| Health-check strategies | `healthcheck.strategy` | `HealthCheckStrategy` (`@checkstack/healthcheck-backend-api`) |
| Health-check collectors | `healthcheck.collector` | `CollectorStrategy` (`@checkstack/healthcheck-backend-api`) |
| Notification strategies | `notification.strategy` | `NotificationStrategy` (`@checkstack/notification-backend-api`) |
| Automation actions | `automation.action` | `ActionDefinition` (built with `defineAction`) |
| Automation triggers | `automation.trigger` | `TriggerDefinition` (built with `defineTrigger`) |
| Telemetry sources | `telemetry.source` | `TelemetrySourceTypeDefinition` |
| Status-page widgets | `statuspage.widgetType` | `WidgetTypeRegistration` (built with `defineWidgetType`) |
| Dashboard blocks | `dashboards.block` | a data source spec or widget spec plus an optional `snapshot` reader |
| Integration providers | `integration.provider` | `IntegrationProvider` |
| Auth strategies | `auth.strategy` | `AuthStrategy` (`@checkstack/auth-backend-api`) |
| Secret backends | `secrets.backend` | `SecretBackend` (`@checkstack/secrets-backend-api`) |
| Storage adapters | `storage.adapter` | `StorageAdapter` (built with `defineStorageAdapter`) |

Extension point ids follow `<owner>.<noun>`, with ONE singular camelCase noun (`statuspage.widgetType`, `oncall.scheduleProvider`), never kebab-case and never plural. They exist only in process: no table, setting or stored row names one, so an id can change without a data migration (a registered DEFINITION id is different; see below).

## The definition shape

```ts
import { type PluginIcon, type Text, Versioned } from "@checkstack/common";

// `RegistryDefinition` of `@checkstack/common`:
interface RegistryDefinition<TConfig> {
  id: string; // unique within the owning registry
  label: Text; // sentence case, shown in the UI
  description?: Text;
  icon?: PluginIcon;
  config: Versioned<TConfig>; // schema, version, migrations
  // optional, additive metadata every registry understands:
  docsUrl?: string;
  category?: string; // open grouping id (required on a health-check strategy, see its page)
  order?: number; // THE ordering name: ascending, ties by label
  deprecated?: { reason: Text; since?: string; replacedBy?: string };
  stability?: "stable" | "beta" | "experimental";
  since?: string;
  keywords?: readonly Text[];
  capabilities?: TCapabilities; // flags, numbers or strings, readable without the code
}
```

Declare behavior as a capability flag, never by testing the id: a queue backend says `capabilities: { distributed: true, persistent: true, ... }` and the UI reads the flag instead of comparing the id to `"memory"` (`QueuePlugin` and `CachePlugin` make `capabilities` required, and the in-process backend declares `isDefault`). Serve the shared fields on the wire with `toRegistryMetaDto({ definition, id })` (it resolves every `Text`) and sort pickers with `compareRegistryEntries`. A `deprecated` entry stays registered and keeps working; pickers stop offering it for new use and show the reason. Never invent `priority`, `rank` or `sortOrder`: the name is `order`.

## Names

One concept has one name in every contract, whether you register a definition in a backend or fill a slot in the frontend:

| Concept | Name | Rule |
| --- | --- | --- |
| Your own id | `id` | The local id. A reference to something registered elsewhere is `<thing>Id`. |
| Display name | `label: Text` | Never `name`, `displayName` or `title`. |
| Heading of a section or card | `title: Text` | Only in slot metadata that extends `SlotHeading`: the page draws it above your component. |
| Explanation | `description: Text` | Text a model reads (an AI tool's description) is a plain `string` instead: nobody translates it. |
| Position in a list | `order?: number` | Ascending: lower comes first. |
| Winner among candidates | `precedence?: number` | The HIGHEST value wins. |
| Place in the short list a picker shows first | `featuredOrder?: number` | Ascending; absent means not featured. |
| Stored data | `config`, `query`, `options`, `payload` | One `Versioned<T>`, never a schema, a version and migrations as separate fields. |
| Default choice | `isDefault?: boolean` | |
| Connection check | `testConnection` | Returns a `ConnectionTestOutcome`. |
| Result flag of an operation | `ok: boolean` | |
| Who may see it | `gate?: Gate` | |

Verbs follow the same idea. You contribute with `register(definition)`, where the argument IS the definition. `register` returns nothing, or a handle that does something for you (the speech library returns where your downloaded files are); a contribution leaves with its plugin, so there is no `dispose` and no `unregister`. A helper that declares something is called `define*` or `create*` and takes one object with `plugin: pluginMetadata`.

In this repository, `scripts/plugin-contract-names.test.ts` holds every extension point and every slot of this repository to this table, and `scripts/plugin-facing-object-args.test.ts` checks the one-object rule.

A queue backend, for example:

```ts
export class BullMQPlugin implements QueuePlugin<BullMQConfig> {
  id = "bullmq"; // stored as the active backend: never rename
  label = "BullMQ (Redis)";
  description = "Distributed queue on Redis.";
  config = new Versioned({ version: 1, schema: bullmqConfigSchema });
  capabilities = { distributed: true, persistent: true, recurring: true, delay: true, priority: true };

  createQueue<T>({ name, config, logger }: CreateQueueArgs<BullMQConfig>): Queue<T> {
    return new BullMQQueue<T>(name, config);
  }
}
```

- The id everyone else sees is `<pluginId>.<id>`. You write the local id (`http`); the extension point adds your plugin id. See [How to write an id](#how-to-write-an-id). Registered ids are persisted by stored rows, so changing one needs a data migration.
- `config` is the single place for the schema, the version and the migrations. Bump the version and add a migration whenever the stored shape changes.
- Mark secret fields with `secret()` (see [Secrets](/checkstack/developer-guide/backend/secrets/)).
- The wire DTOs keep their field names (`connectionSchema`, `configSchema`) so API snapshots do not change; the DTO builders map `config` onto them. The auth strategy DTOs serve the shared registry metadata (`label`, `description`, `icon`, `order`, `category`, ...) like every other registry.
- Auth strategies are registry definitions like the others: `label`, `config` (a `Versioned`) and the shared metadata, plus a declared `kind`. Registration runs the bounds audit; `Versioned` checks the migration chain at construction. The ids of the four built-ins (`credential`, `github`, `ldap`, `saml`) are stored without a prefix; the id of every new strategy gets one.
- Registry classes for health checks (`StrategyRegistry`, `CollectorRegistryStore`, `createHealthCheckRegistries`) live in `core/healthcheck-execution`; the health-check plugin owns them, registers both extension points and provides the read side as `healthcheckServices.healthCheckRegistry` and `healthcheckServices.collectorRegistry`. These resolve qualified ids (`<pluginId>.<id>`) only. The handle is bound to the calling plugin, so there is no `pluginMetadata` argument. A few handles register by kind (`usageMetricsExtensionPoint.register({ kind: "counter", ... })`) or carry a second operation that is not a registry entry (`entityKindExtensionPoint.registerKindExtension`, `automationTargetProviderExtensionPoint.membershipChanged`).
- A data source or widget's wall-screen snapshot reader travels WITH its block: `dashboardBlockExtensionPoint.register({ ...spec, snapshot: reader })` registers once.

## How to write an id

Write the local id in every contribution. The extension point qualifies it with your plugin id, so nothing you register can land in another plugin's namespace:

```ts
env.getExtensionPoint(healthCheckStrategyExtensionPoint).register({
  id: "nats", // stored as "acme-nats.nats"
  /* ... */
});
```

- An id you already qualified with your OWN plugin id (`acme-nats.nats`) is taken as it is, so you can share one constant between packages.
- An id with a dot that starts with anything else is refused, and the error names your plugin and the extension point.
- When you REFER to something another plugin registered, write its full id (`integration-jira.create_issue`).

A few points take a word of the platform's vocabulary instead of a name of yours, and keep it as you wrote it: an entity or GitOps `kind`, a telemetry `signal`, a `pathPrefix`, and the `id` of an automation target dimension, a system hub contributor and a secret reference contributor.

## Icons: show your own logo

`icon` is a `PluginIcon` from `@checkstack/common`: a lucide or built-in brand name (`"Webhook"`, `"Github"`) OR the plugin's own logo, so a third party never edits core to appear in a picker.

```ts
import type { PluginIcon } from "@checkstack/common";

const byName: PluginIcon = "Webhook";
const inline: PluginIcon = {
  svg: '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z" fill="currentColor"/></svg>',
};
const hosted: PluginIcon = { url: "https://cdn.example.com/acme.svg" };
```

- `{ svg }` is at most 16 KB and is reduced to a safe subset (`sanitizeSvg`: shapes, gradients, presentation attributes; no scripts, styles, `foreignObject`, event handlers or external references). It inherits `currentColor`, so a monochrome logo follows the theme. Markup that sanitizes to nothing is rejected when the contract validates it.
- `{ url }` is at most 2 KB and must be `https://`, a same-origin absolute path (`/assets/...`), or a `data:image/png|webp|svg+xml` URI. It renders as an `<img>` (no alt text, no referrer, lazy).
- Contracts validate with `pluginIconSchema`; the UI renders every form with the one `DynamicIcon` component of `@checkstack/ui`.
- Route and settings-page icons (the shell's information architecture) stay a closed lucide name: a plugin cannot add a level-1 node.

## Qualified ids and the owned registry

Every registry is built on `createOwnedRegistry` (id-keyed) or `createOwnedList` (contributions without an id) from `@checkstack/backend-api`. It gives each registry the same guarantees:

- **Qualified ids.** The extension point hands your registry the id in the form its `contributions` declare (`"local"` or `"qualified"`), and the registry checks it again. `idMode: "prefix"` takes the local id and stores `<pluginId>.<localId>`. `"verify"` takes the qualified id and rejects one outside the contributor's plugin id (the spoofing check; a plugin that keeps legacy ids declares them with `allowedNamespaces`). `"legacy"` is `"verify"` for a registry whose built-in ids were stored without a prefix before this rule (`memory`, `bullmq`, `redis`): a plugin that ships with the platform keeps them, and the id of every other plugin is qualified. So the queue backend `nats` of plugin `acme-nats` is stored as `acme-nats.nats`. `"global"` is for keys that are not a plugin's own name (a URL, a single slot, a word of the platform's vocabulary), and `notNamespaced` says why.
- **Duplicates throw**, naming both plugins: `Duplicate healthcheck.strategy "a.http": plugin 'a' already registered it, so plugin 'b' cannot register it too. [CSP303]` There is no silent overwrite and no "keep the first".
- **Uninstall removes contributions.** Every owned registry joins a process roster and the plugin manager calls `unregisterByOwner` on all of them when a plugin is uninstalled. The health-check strategy and collector registries are no exception: there is no health-check special case in the plugin manager. Use `onRemoved` for secondary state (derived access rules, caches, timers).

```ts
import { createOwnedRegistry } from "@checkstack/backend-api";

const registry = createOwnedRegistry<MyDefinition>({
  name: "my-plugin.thing", // the extension point id, unique repo-wide
  idMode: "prefix",
  validate: ({ definition, id }) => enforceConfigBounds({ label: id, schema: definition.config.schema }),
});
// in the extension point factory: ({ plugin }) => ({ register: (definition) => { registry.register({ owner: plugin, definition }); } })
```

`@checkstack/common` has the id helpers: `qualifyId`, `parseQualifiedId`, `isQualifiedBy`, `assertQualifiedBy`, `qualifiedIdSchema`. In this repository, `scripts/registry-owned.test.ts` fails when a package owns an extension point without an owned registry.

### Qualifying persisted ids later

Changing a persisted id is a data migration. Generate a NEW migration (never edit an old one, see the migrations rules), then paste the output of `qualifyIdsSql` from `@checkstack/drizzle-helper` into it:

```ts
import { qualifyIdsSql } from "@checkstack/drizzle-helper";

console.log(
  qualifyIdsSql({
    schema: "plugin_queue",
    table: "settings",
    column: "backend",
    mapping: [{ from: "memory", to: "queue-memory.memory" }],
  }),
);
```

Keep reading the old id for one release only if stored rows outside the database (manifests, files) name it.

## Connection tests

Every contributor that can be checked before use (integration provider, auth strategy, secrets backend, telemetry source, storage adapter) returns `ConnectionTestOutcome` from `@checkstack/common` and the RPC serves `connectionTestResultSchema`:

```ts
interface ConnectionTestOutcome {
  ok: boolean; // false = the check completed and the target is unusable
  message: Text;
  details?: string;
  durationMs?: number; // measured by runConnectionTest when absent
}
```

Wrap the call in `runConnectionTest({ test })`: it measures the duration and turns a throw into a failed result. An integration provider implements `testConnection({ config })`.

## Config validators and older stored configs

A `ConfigRegistryValidator` may implement `configOf({ typeId })` (use `versionedConfigOf`). The AI dry run then also accepts a config written in an older shape of the part when its migration chain carries it to the current schema.

## Translatable text

`label` and `description` are `Text`: a plain English string or a `MessageRef` made by `defineMessages({ plugin: pluginMetadata, messages })` in `@checkstack/common`. The registry that serves a definition to the UI, the API or an AI agent resolves it (English in 1.0), so the wire DTOs carry plain strings. `toRegistryMetaDto` does that for every shared field:

```ts
import { defineMessages, toRegistryMetaDto } from "@checkstack/common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    http: "HTTP",
    httpDescription: "Check an HTTP endpoint.",
  },
});

// healthCheckStrategyExtensionPoint comes from @checkstack/healthcheck-backend-api
env.getExtensionPoint(healthCheckStrategyExtensionPoint).register({
  id: "http",
  label: messages.http,
  description: messages.httpDescription,
  /* config ... */
});

// in a router that returns the definition: { id, label: "HTTP", description, icon, ... }
const meta = toRegistryMetaDto({ definition: strategy, id: "healthcheck-http.http" });
```

Use `resolveText` wherever you render, sort, search or interpolate a `Text` yourself. The registered `id` is never translated. The same type is used for access resources, rules and capabilities (resolved when you call `defineResource`, `defineAccessRule` and `defineCapabilities`), settings descriptors and tour chapters. `defineAccessRule` and `defineResource` require both `label` (the noun people read, for example "Health check") and `labelPlural` ("Health checks"). Automation actions and triggers require a `category`, the group heading their picker shows.

## Bounds audit at registration

In development and test (`NODE_ENV !== "production"`) every registered config schema is audited with `enforceConfigBounds`: each field must be described, and every string, number and array bounded. A violation fails the contributing plugin's boot with every issue at once, for example:

```text
Config schema of strategy:healthcheck-http.http breaks the 1.0 bounds contract:
  - url: string without .max() [CSP307]
```

This replaces the per-package "every field is described and bounded" test copies. Keep a package test only for a specific bound ("rejects a timeout above ten minutes"). The migration chain is enforced by `Versioned` itself, and `bun run check:ai-exposure` covers `meta.ai` on every procedure.

## Single-owner extension points

Use `createExtensionPoint` for a registry many plugins add to, for example the storage platform's `storageAdapterExtensionPoint` (`storage.adapter`), where every adapter registers and the configured one is selected by id. Use `createSingleOwnerExtensionPoint` for a slot where two contributors cannot coexist (the active backend of a kind, a default). The platform has three, and each of them connects two plugins that ship with it: `triage.systemDirectory` (the catalog names the systems), `automation.healthState` and `satellite.checkBridge` (the health-check plugin supplies both). They are in the `./host` entry of their package, so your plugin cannot take their place. Declare one of your own like this:

```ts
import { createSingleOwnerExtensionPoint } from "@checkstack/backend-api";

export interface DefaultExporterExtensionPoint {
  provide(exporter: Exporter): void; // Exporter: your plugin's own interface
}

export const defaultExporterExtensionPoint =
  createSingleOwnerExtensionPoint<DefaultExporterExtensionPoint>({ plugin: pluginMetadata, id: "defaultExporter" });
```

A second plugin asking for the handle fails its own boot:

```text
Extension point 'my-plugin.defaultExporter' accepts a single contributor: plugin 'a' already contributes to it, so plugin 'b' cannot. [CSP203]
```

Two plugins offering the same extension point also fail, naming both.

## Failures name the contributor

A contribution that throws (an invalid definition, a duplicate id) is reported with the contributing plugin and the extension point:

```text
Plugin 'healthcheck-foo' failed contributing to extension point 'healthcheck.strategy' (register): ...
```

Async contributions are attributed the same way. A broken definition is the contributor's bug, so the message points at it, not at the plugin that owns the registry.

## List what is registered

`pluginmanager.listExtensionPoints` lists every extension point on the instance, the plugin that offers it, whether it is single-owner and, per contributing plugin, each contribution (method and id). It is exposed as an AI read tool, so an agent discovers the parts available on THIS instance instead of guessing:

```ts
const { extensionPoints } = await client.listExtensionPoints();
// [{ id, description, since, owner, singleContributor, contributors: [{ pluginId, contributions: [{ method, id }] }] }]
```

In a backend, the same data is `pluginManager.listExtensionPoints()`.

## Testing a registry contribution

Run your plugin's `register()` and `init()` with `createTestPlugin` in a unit test. It holds every contribution to the rules of its extension point (an id in your namespace and used once, a described and bounded config, a method that exists), so a definition the host would refuse fails the test. `bun run doctor` checks the same. See [What createTestPlugin refuses](/checkstack/developer-guide/testing/backend-utilities/#what-createtestplugin-refuses).

The rules are part of the extension point: `createExtensionPoint({ plugin, id, contributions })` says for each method in which form the owner receives the id (`local`, `qualified`, `legacy`, `given`; the contributor writes the local id in every case but `given`) and which configs are audited. In this repository `scripts/extension-point-contributions.test.ts` keeps them in step with the registries.

Add a test with an OLD stored row (an earlier version, a secret written in the old form) and assert it still loads through `config.parse`. In this repository, `scripts/registry-stored-config-compat.test.ts` does this for every telemetry source and status-page widget, and `scripts/registry-id-stability.test.ts` pins every registered id and config version against a baseline that must never be regenerated.

## Next steps

- [Plugin settings](/checkstack/developer-guide/backend/settings/)
- [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/)
- [Extension points (frontend)](/checkstack/developer-guide/frontend/extension-points/)
