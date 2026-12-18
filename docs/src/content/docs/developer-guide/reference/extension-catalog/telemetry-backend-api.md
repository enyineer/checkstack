---
title: "Extension catalog: telemetry-backend-api"
description: "Slots and extension points defined by the telemetry-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/telemetry-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `telemetry.deriveTap`

Connect a signal's post-flush record tap to the platform's derive dispatcher so derive sources can read it.

- Export: `telemetryDeriveTapExtensionPoint` from `@checkstack/telemetry-backend-api`
- Defined in: `core/telemetry-backend-api/src/derive-tap.ts`
- Interface: `TelemetryDeriveTapExtensionPoint`

Interface (`TelemetryDeriveTapExtensionPoint`):

```ts
/** Connect a tap. Returns the DISCONNECT function: after it runs, the dispatch handed to `onReady` becomes a no-op (and a tap still buffered before the dispatcher existed never fires). The platform also disconnects every tap of a plugin when that plugin is uninstalled. */
register(input: { /** The signal whose flushed batches the caller will dispatch. */ signal: TelemetrySignal; onReady(dispatch: TelemetryDeriveDispatch): void; }): () => void;
```

Usage:

```ts
import { telemetryDeriveTapExtensionPoint } from "@checkstack/telemetry-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(telemetryDeriveTapExtensionPoint).register(/* see the signature above */);
```

### `telemetry.sink`

Register the sink a signal-owning plugin uses to store ingested telemetry records.

- Export: `telemetrySinkExtensionPoint` from `@checkstack/telemetry-backend-api`
- Defined in: `core/telemetry-backend-api/src/sink.ts`
- Interface: `TelemetrySinkExtensionPoint`

Interface (`TelemetrySinkExtensionPoint`):

```ts
register(contribution: TelemetrySinkContribution): void;
```

Usage:

```ts
import { telemetrySinkExtensionPoint } from "@checkstack/telemetry-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(telemetrySinkExtensionPoint).register(/* contribution: TelemetrySinkContribution */);
```

### `telemetry.source`

Register a telemetry source type (a way to pull or receive telemetry from an external system).

- Export: `telemetrySourceExtensionPoint` from `@checkstack/telemetry-backend-api`
- Defined in: `core/telemetry-backend-api/src/source-type.ts`
- Interface: `TelemetrySourceExtensionPoint`

Interface (`TelemetrySourceExtensionPoint`):

```ts
register(def: TelemetrySourceTypeDefinition): void;
```

Usage:

```ts
import { telemetrySourceExtensionPoint } from "@checkstack/telemetry-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(telemetrySourceExtensionPoint).register(/* def: TelemetrySourceTypeDefinition */);
```
