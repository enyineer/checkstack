---
title: "Extension catalog: integration"
description: "Slots and extension points defined by the integration plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/integration-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `integration.provider`

Register an integration provider: connection metadata, dropdown resolvers and a connection test.

- Export: `integrationProviderExtensionPoint` from `@checkstack/integration-backend`
- Defined in: `core/integration-backend/src/index.ts`
- Interface: `IntegrationProviderExtensionPoint`

Interface (`IntegrationProviderExtensionPoint`):

```ts
register<TConnection = undefined>(provider: IntegrationProvider<TConnection>): void;
```

Usage:

```ts
import { integrationProviderExtensionPoint } from "@checkstack/integration-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(integrationProviderExtensionPoint).register(/* provider: IntegrationProvider<TConnection> */);
```
