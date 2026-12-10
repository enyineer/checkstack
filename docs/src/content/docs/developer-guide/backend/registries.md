---
title: "Registries and extension points"
description: "The one definition shape every registry takes, single-owner extension points, contributor-attributed errors and how to list what is registered."
---

Every registry that plugins contribute to (queue and cache backends, integration providers, health-check strategies and collectors, notification strategies) takes the same definition shape, and every extension point reports who contributed what.

## The definition shape

```ts
import { Versioned, type RegistryDefinition } from "@checkstack/common";

interface RegistryDefinition<TConfig> {
  id: string; // unique within the owning registry
  label: string; // sentence case, shown in the UI
  description?: string;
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
- Auth strategies keep a flat `configSchema`, `configVersion` and `migrations` (the helper `authStrategyConfig` bridges them to a `Versioned`).

## Bounds audit at registration

In development and test (`NODE_ENV !== "production"`) every registered config schema is audited with `enforceConfigBounds`: each field must be described, and every string, number and array bounded. A violation fails the contributing plugin's boot with every issue at once, for example:

```text
Config schema of strategy:healthcheck-http.http breaks the 1.0 bounds contract:
  - url: string without .max()
```

This replaces the per-package "every field is described and bounded" test copies. Keep a package test only for a specific bound ("rejects a timeout above ten minutes"). The migration chain is enforced by `Versioned` itself, and `bun run check:ai-exposure` covers `meta.ai` on every procedure.

## Single-owner extension points

Use `createExtensionPoint` for a registry many plugins add to. Use `createSingleOwnerExtensionPoint` for a slot only one plugin may fill:

```ts
import { createSingleOwnerExtensionPoint } from "@checkstack/backend-api";

export const storageBackendExtensionPoint =
  createSingleOwnerExtensionPoint<StorageBackendHandle>("script-packages.storage");
```

A second plugin asking for the handle fails its own boot:

```text
Extension point 'script-packages.storage' accepts a single contributor: plugin 'a' already contributes to it, so plugin 'b' cannot.
```

Two plugins offering the same extension point also fail, naming both.

## Failures name the contributor

A contribution that throws (an invalid definition, a duplicate id) is reported with the contributing plugin and the extension point:

```text
Plugin 'healthcheck-foo' failed contributing to extension point 'healthcheck.strategy' (registerStrategy): ...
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

Register your definition against the real registry class in a unit test: the bounds audit, secret id validation and the migration chain all run at registration, so a bad definition fails the test. Add a test with an OLD stored row (an earlier version, a secret written in the old form) and assert it still loads through `config.parse`.

## Next steps

- [Plugin settings](/checkstack/developer-guide/backend/settings/)
- [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/)
- [Extension points (frontend)](/checkstack/developer-guide/frontend/extension-points/)
