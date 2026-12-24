---
title: "Extension catalog: integration-backend-api"
description: "Slots and extension points defined by the integration-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/integration-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `integration.connection-usage`

Report what uses an integration connection, so it is shown before one is deleted.

- Export: `connectionUsageExtensionPoint` from `@checkstack/integration-backend-api`
- Defined in: `core/integration-backend-api/src/connection-usage.ts`
- Interface: `ConnectionUsageExtensionPoint`

Interface (`ConnectionUsageExtensionPoint`):

```ts
register(contributor: ConnectionUsageContributor): void;
```

Usage:

```ts
import { connectionUsageExtensionPoint } from "@checkstack/integration-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(connectionUsageExtensionPoint).register(contributor); // contributor: ConnectionUsageContributor
```

### `integration.provider`

Register an integration provider: connection metadata, dropdown resolvers and a connection test.

- Export: `integrationProviderExtensionPoint` from `@checkstack/integration-backend-api`
- Defined in: `core/integration-backend-api/src/extension-points.ts`
- Interface: `IntegrationProviderExtensionPoint`

Interface (`IntegrationProviderExtensionPoint`):

```ts
register<TConnection = undefined>(provider: IntegrationProvider<TConnection>): void;
```

Usage:

```ts
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(integrationProviderExtensionPoint).register(provider); // provider: IntegrationProvider<TConnection>
```
