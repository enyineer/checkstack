---
title: "Extension catalog: satellite"
description: "Slots and extension points defined by the satellite plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/satellite-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `satellite.capability`

Register a satellite capability handler that ingests the telemetry a satellite forwards for one `kind` and builds the config pushed back to it. The satellite plugin implements this extension point; domain plugins register their handlers against it. satellite-backend registers the concrete registry as its implementation in `register()` (buffered), so load order does not matter.

- Export: `satelliteCapabilityExtensionPoint` from `@checkstack/satellite-backend`
- Defined in: `core/satellite-backend/src/capability-registry.ts`
- Interface: `SatelliteCapabilityRegistry`

Interface (`SatelliteCapabilityRegistry`):

```ts
register(handler: SatelliteCapabilityHandler): void;
/** Ask the core to rebuild + push `capability_config` for `kind` to the given satellite (or to all connected satellites when `satelliteId` is omitted). Cross-pod: satellite-backend fans this out via a broadcast domain event so whichever pod holds the socket does the push. */
notifyCapabilityConfigChanged(input: { kind: string; satelliteId?: string; }): void;
```

Usage:

```ts
import { satelliteCapabilityExtensionPoint } from "@checkstack/satellite-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(satelliteCapabilityExtensionPoint).register(/* handler: SatelliteCapabilityHandler */);
```

### `satellite.checkBridge`

Supply the bridge that hands health-check assignments to satellites and ingests their results.

- Export: `satelliteCheckBridgeExtensionPoint` from `@checkstack/satellite-backend`
- Defined in: `core/satellite-backend/src/check-bridge.ts`
- Interface: `SatelliteCheckBridgeRegistry`

Interface (`SatelliteCheckBridgeRegistry`):

```ts
register(bridge: SatelliteCheckBridge): void;
/** Ask the core to push the fresh assignment list to every satellite connected to THIS pod. Call it whenever the set of assignments changed. */
notifyAssignmentsChanged(): Promise<void>;
/** Run one assignment ONCE on a satellite and return its RAW result, without persisting anything. Works from any pod: the request is routed to the pod holding the satellite's socket. Throws when the satellite does not answer within `timeoutMs` or answers with an error. */
runTest(input: SatelliteTestRunInput): Promise<ResultMessage>;
```

Usage:

```ts
import { satelliteCheckBridgeExtensionPoint } from "@checkstack/satellite-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(satelliteCheckBridgeExtensionPoint).register(/* bridge: SatelliteCheckBridge */);
```
