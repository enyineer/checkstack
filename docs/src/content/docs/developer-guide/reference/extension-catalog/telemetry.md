---
title: "Extension catalog: telemetry"
description: "Slots and extension points defined by the telemetry plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/telemetry-backend`, `@checkstack/telemetry-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `plugin.telemetry.signals-explorer.tab`

One tab of the Signals explorer. Contributed by a stream plugin.

- Export: `SignalsExplorerTabSlot` from `@checkstack/telemetry-common`
- Defined in: `core/telemetry-common/src/signals-explorer.ts`
- Context: `SignalsExplorerTabContext`
- Metadata: `SignalsExplorerTabMetadata`

Context (`SignalsExplorerTabContext`):

```ts
/** The tab's kind (its own `metadata.kind`). */
kind: string;
/** Current filters, read from the URL. */
filters: SignalsFilters;
/** Patch the filters (writes the URL; history is replaced, not pushed). */
setFilters: (patch: SignalsFiltersPatch) => void;
/** Global scope environment id, when one is selected. */
environmentId?: string;
/** Resolved time window (ISO-8601) from the global scope. */
from: string;
to: string;
/** True when the window follows "now" (auto refresh is on). */
live: boolean;
/** Auto-refresh interval in seconds (0 = off). */
refreshSeconds: number;
/** Report the choices and labels the tab knows for filter keys (stream names, system names, services). The shell uses them as chip labels and as the "Add filter" choices. Pass a stable object (`useMemo`). */
reportFilterOptions: (options: SignalsFilterOptions) => void;
/** Report the current view as an ad-hoc query, or `undefined` when it has none. */
setOpenAsQuery: (query: SignalsOpenAsQuery | undefined) => void;
/** The filter key the user is currently choosing a value for in the "Add filter" popover, or `undefined`. Tabs use it (with `needsFilterOptions`) to load the choices lazily. */
pickerKey?: SignalsFilterKey;
/** Href of another explorer view, keeping the current global scope. */
buildHref: (args: { kind: string; filters?: SignalsFiltersPatch }) => string;
```

Metadata (`SignalsExplorerTabMetadata`):

```ts
/** URL segment of the tab: `/signals/<kind>`. */
kind: string;
/** Tab label, e.g. "Logs". */
label: string;
/** Tab order, ascending. */
order: number;
/** Filter keys this tab honours; the chip row offers only these. */
supportedFilters: readonly SignalsFilterKey[];
/** Read gate of the tab. The tab shows when the user holds `accessRule` globally OR any team grant on `objectType` (the multi-stream reads are `listFilter` scoped, so a team grant on one stream is enough). */
access: { accessRule: AccessRule; objectType: ResourceType };
/** Optional hook returning the count shown on the tab: what the tab shows in the selected time range (`total`, plus `problems` for the red "1/4" look). It must be ONE cheap, set-based read over the covered streams (a plugin's `count*AcrossStreams`). The shell mounts it for the active tab and, once that count is in, for the others; it passes `enabled: false` for a tab it does not want counted yet, so the hook MUST forward that to its query. Return `undefined` while loading or disabled. */
useTabCount?: (args: SignalsTabCountArgs) => SignalsTabCount | undefined;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SignalsExplorerTabSlot } from "@checkstack/telemetry-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SignalsExplorerTabSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: SignalsExplorerTabContext
  metadata: { /* SignalsExplorerTabMetadata */ },
});
```

### `plugin.telemetry.source-config`

Slot for a source type to replace the schema-driven config form with a bespoke editor. The generic editor renders DynamicForm from the type's serialized config schema; a filler whose METADATA `sourceTypeId` matches the instance's source type takes over the config section instead (the host filters fillers by metadata, so unrelated fillers are never mounted).

- Export: `SourceConfigSlot` from `@checkstack/telemetry-common`
- Defined in: `core/telemetry-common/src/slots.ts`
- Context: `{ /** Qualified source type id of the instance being edited. */ sourceTypeId: string; config: Record<string, unknown>; onConfigChange: (config: Record<string, unknown>) => void; disabled?: boolean; }`
- Metadata: `{ /** Qualified source type id this bespoke editor implements. */ sourceTypeId: string; }`

Context:

```ts
/** Qualified source type id of the instance being edited. */
sourceTypeId: string;
config: Record<string, unknown>;
onConfigChange: (config: Record<string, unknown>) => void;
disabled?: boolean;
```

Metadata:

```ts
/** Qualified source type id this bespoke editor implements. */
sourceTypeId: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SourceConfigSlot } from "@checkstack/telemetry-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SourceConfigSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: the context type above
  metadata: { /* the metadata type above */ },
});
```

## Backend extension points

### `telemetry.deriveTap`

Connect a signal's post-flush record tap to the platform's derive dispatcher so derive sources can read it.

- Export: `telemetryDeriveTapExtensionPoint` from `@checkstack/telemetry-backend`
- Defined in: `core/telemetry-backend/src/extension-points.ts`
- Interface: `TelemetryDeriveTapExtensionPoint`

Interface (`TelemetryDeriveTapExtensionPoint`):

```ts
register(input: { /** The signal whose flushed batches the caller will dispatch. */ signal: TelemetrySignal; onReady(dispatch: TelemetryDeriveDispatch): void; }): void;
```

Usage:

```ts
import { telemetryDeriveTapExtensionPoint } from "@checkstack/telemetry-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(telemetryDeriveTapExtensionPoint).register(/* see the signature above */);
```

### `telemetry.sink`

Register the sink a signal-owning plugin uses to store ingested telemetry records.

- Export: `telemetrySinkExtensionPoint` from `@checkstack/telemetry-backend`
- Defined in: `core/telemetry-backend/src/extension-points.ts`
- Interface: `TelemetrySinkExtensionPoint`

Interface (`TelemetrySinkExtensionPoint`):

```ts
register(contribution: TelemetrySinkContribution): void;
```

Usage:

```ts
import { telemetrySinkExtensionPoint } from "@checkstack/telemetry-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(telemetrySinkExtensionPoint).register(/* contribution: TelemetrySinkContribution */);
```

### `telemetry.source`

Register a telemetry source type (a way to pull or receive telemetry from an external system).

- Export: `telemetrySourceExtensionPoint` from `@checkstack/telemetry-backend`
- Defined in: `core/telemetry-backend/src/extension-points.ts`
- Interface: `TelemetrySourceExtensionPoint`

Interface (`TelemetrySourceExtensionPoint`):

```ts
register(def: TelemetrySourceTypeDefinition): void;
```

Usage:

```ts
import { telemetrySourceExtensionPoint } from "@checkstack/telemetry-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(telemetrySourceExtensionPoint).register(/* def: TelemetrySourceTypeDefinition */);
```
