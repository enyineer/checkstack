---
title: "Extension catalog: satellite-backend-api"
description: "Slots and extension points defined by the satellite-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/satellite-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `satellite.capability`

Register a satellite capability handler that ingests the telemetry a satellite forwards for one `kind` and builds the config pushed back to it. The satellite plugin implements this extension point; domain plugins register their handlers against it. satellite-backend registers the concrete registry as its implementation in `register()` (buffered), so load order does not matter.

- Export: `satelliteCapabilityExtensionPoint` from `@checkstack/satellite-backend-api`
- Defined in: `core/satellite-backend-api/src/capability.ts`
- Interface: `SatelliteCapabilityRegistry`

Interface (`SatelliteCapabilityRegistry`):

```ts
register<TPayload>(handler: SatelliteCapabilityHandler<TPayload>): void;
/** Ask the core to rebuild + push the `capability_config` of a capability to the given satellite (or to all connected satellites when `satelliteId` is omitted). Cross-pod: satellite-backend fans this out via a broadcast domain event so whichever pod holds the socket does the push. */
notifyCapabilityConfigChanged(input: { capabilityId: string; satelliteId?: string; }): void;
```

Usage:

```ts
import { satelliteCapabilityExtensionPoint } from "@checkstack/satellite-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(satelliteCapabilityExtensionPoint).register(handler); // handler: SatelliteCapabilityHandler<TPayload>
```
