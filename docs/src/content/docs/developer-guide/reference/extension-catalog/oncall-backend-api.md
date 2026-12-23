---
title: "Extension catalog: oncall-backend-api"
description: "Slots and extension points defined by the oncall-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/oncall-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `oncall.pagingSyncProvider`

Contribute a provider that mirrors on-call pages to an external incident system.

- Export: `pagingSyncProviderExtensionPoint` from `@checkstack/oncall-backend-api`
- Defined in: `core/oncall-backend-api/src/index.ts`
- Interface: `PagingSyncProviderExtensionPoint`

Interface (`PagingSyncProviderExtensionPoint`):

```ts
/** Register a paging-sync provider (PagerDuty, Opsgenie style). The handle is bound to the calling plugin: the stored id is `<pluginId>.<provider.id>`, a duplicate throws naming both plugins, and the provider leaves with the plugin on uninstall. */
register<TConfig>(provider: PagingSyncProvider<TConfig>): void;
```

Usage:

```ts
import { pagingSyncProviderExtensionPoint } from "@checkstack/oncall-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(pagingSyncProviderExtensionPoint).register(provider); // provider: PagingSyncProvider<TConfig>
```

### `oncall.scheduleProvider`

Contribute an on-call schedule provider.

- Export: `scheduleProviderExtensionPoint` from `@checkstack/oncall-backend-api`
- Defined in: `core/oncall-backend-api/src/index.ts`
- Interface: `ScheduleProviderExtensionPoint`

Interface (`ScheduleProviderExtensionPoint`):

```ts
/** Register a schedule provider. The handle is bound to the calling plugin: the stored id is `<pluginId>.<provider.id>`, a duplicate throws naming both plugins, and the provider leaves with the plugin on uninstall. Registration is buffered: load order does not matter. */
register<TConfig>(provider: ScheduleProvider<TConfig>): void;
```

Usage:

```ts
import { scheduleProviderExtensionPoint } from "@checkstack/oncall-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(scheduleProviderExtensionPoint).register(provider); // provider: ScheduleProvider<TConfig>
```
