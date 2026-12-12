---
title: "Registries and extension points"
description: "The one definition shape every registry takes, single-owner extension points, contributor-attributed errors and how to list what is registered."
---

Every registry that plugins contribute to takes the same definition shape, every extension point has one verb (`register`), and every extension point reports who contributed what.

| Registry | Extension point id | Definition |
| --- | --- | --- |
| Queue backends | `queue.backend` | `QueuePlugin` |
| Cache backends | `cache.backend` | `CachePlugin` |
| Health-check strategies | `healthcheck.strategy` | `HealthCheckStrategy` |
| Health-check collectors | `healthcheck.collector` | `CollectorStrategy` |
| Notification strategies | `notification.strategy` | `NotificationStrategy` |
| Automation actions | `automation.action` | `ActionDefinition` (built with `defineAction`) |
| Automation triggers | `automation.trigger` | `TriggerDefinition` (built with `defineTrigger`) |
| Telemetry sources | `telemetry.source` | `TelemetrySourceTypeDefinition` |
| Status-page widgets | `statuspage.widgetType` | `WidgetTypeRegistration` (built with `defineWidgetType`) |
| Dashboard blocks | `dashboards.block` | a data source spec or widget spec plus an optional `snapshot` reader |
| Integration providers | `integration.provider` | `IntegrationProvider` |
| Auth strategies | `auth.strategy` | `AuthStrategy` |

Extension point ids follow `<owner>.<noun>`. They exist only in process: no table, setting or stored row names one, so an id can change without a data migration (a registered DEFINITION id is different; see below).

## The definition shape

```ts
import { Versioned, type RegistryDefinition } from "@checkstack/common";

interface RegistryDefinition<TConfig> {
  id: string; // unique within the owning registry
  label: Text; // sentence case, shown in the UI
  description?: Text;
  icon?: LucideIconName;
  config: Versioned<TConfig>; // schema, version, migrations
}
```

A queue backend, for example:

```ts
export class BullMQPlugin implements QueuePlugin<BullMQConfig> {
  id = "bullmq";
  label = "BullMQ (Redis)";
  description = "Distributed queue on Redis.";
  config = new Versioned({ version: 1, schema: bullmqConfigSchema });
}
```

- A registry's qualified id is derived from the contributing plugin (`<pluginId>.<id>`), never passed as an argument. Registered ids are persisted by stored rows, so changing one needs a data migration.
- `config` is the single place for the schema, the version and the migrations. Bump the version and add a migration whenever the stored shape changes.
- Mark secret fields with `secret()` (see [Secrets](/checkstack/developer-guide/backend/secrets/)).
- The wire DTOs keep their field names (`displayName`, `connectionSchema`, `configSchema`) so API snapshots do not change; the DTO builders map `label` and `config` onto them.
- Auth strategies keep a flat `configSchema`, `configVersion` and `migrations`; registration still runs the bounds audit and the migration chain check on them.
- Every extension point takes `register(definition)`. The handle is bound to the calling plugin, so there is no `pluginMetadata` argument. A few handles register by kind (`usageMetricsExtensionPoint.register({ kind: "counter", ... })`) or carry a second operation that is not a registry entry (`entityKindExtensionPoint.registerKindExtension`, `triageScopeExtensionPoint.provideDirectory`).
- A data source or widget's wall-screen snapshot reader travels WITH its block: `dashboardBlockExtensionPoint.register({ ...spec, snapshot: reader })` registers once.

## Translatable text

`label` and `description` are `Text`: a plain English string or a `MessageRef` made by `defineMessages(pluginMetadata, { ... })` in `@checkstack/common`. The registry that serves a definition to the UI, the API or an AI agent resolves it with `resolveText` (English in 1.0), so the wire DTOs keep plain strings:

```ts
import { defineMessages, resolveText } from "@checkstack/common";

const messages = defineMessages(pluginMetadata, {
  http: "HTTP",
  httpDescription: "Check an HTTP endpoint.",
});

env.getExtensionPoint(healthCheckStrategyExtensionPoint).register({
  id: "http",
  label: messages.http,
  description: messages.httpDescription,
  /* config ... */
});

// in a router that returns the definition
displayName: resolveText(strategy.label),
```

Resolve a `Text` wherever you render, sort, search or interpolate it. The registered `id` is never translated. The same type is used for access resources, rules and capabilities (resolved when you call `defineResource`, `defineAccessRule` and `defineCapabilities`), settings descriptors and tour chapters.

## Bounds audit at registration

In development and test (`NODE_ENV !== "production"`) every registered config schema is audited with `enforceConfigBounds`: each field must be described, and every string, number and array bounded. A violation fails the contributing plugin's boot with every issue at once, for example:

```text
Config schema of strategy:healthcheck-http.http breaks the 1.0 bounds contract:
  - url: string without .max()
```

This replaces the per-package "every field is described and bounded" test copies. Keep a package test only for a specific bound ("rejects a timeout above ten minutes"). The migration chain is enforced by `Versioned` itself, and `bun run check:ai-exposure` covers `meta.ai` on every procedure.

## Single-owner extension points

Use `createExtensionPoint` for a registry many plugins add to, for example script-packages' `blobStoreExtensionPoint` (`script-packages.blobStore`), where every storage backend registers and the configured one is selected by id. Use `createSingleOwnerExtensionPoint` for a slot where two contributors cannot coexist (the active backend of a kind, a default). The built-in plugins currently use only multi-contributor points; the example below is illustrative:

```ts
import { createSingleOwnerExtensionPoint } from "@checkstack/backend-api";

export interface DefaultExporterExtensionPoint {
  provide(exporter: Exporter): void; // Exporter: your plugin's own interface
}

export const defaultExporterExtensionPoint =
  createSingleOwnerExtensionPoint<DefaultExporterExtensionPoint>("my-plugin.defaultExporter");
```

A second plugin asking for the handle fails its own boot:

```text
Extension point 'my-plugin.defaultExporter' accepts a single contributor: plugin 'a' already contributes to it, so plugin 'b' cannot.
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
// [{ id, owner, singleContributor, contributors: [{ pluginId, contributions: [{ method, id }] }] }]
```

In a backend, the same data is `pluginManager.listExtensionPoints()`.

## Testing a registry contribution

Register your definition against the real registry class in a unit test: the bounds audit, secret id validation and the migration chain all run at registration, so a bad definition fails the test. Add a test with an OLD stored row (an earlier version, a secret written in the old form) and assert it still loads through `config.parse`. `scripts/registry-stored-config-compat.test.ts` does this for every telemetry source and status-page widget, and `scripts/registry-id-stability.test.ts` pins every registered id and config version against a baseline that must never be regenerated.

## Next steps

- [Plugin settings](/checkstack/developer-guide/backend/settings/)
- [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/)
- [Extension points (frontend)](/checkstack/developer-guide/frontend/extension-points/)
