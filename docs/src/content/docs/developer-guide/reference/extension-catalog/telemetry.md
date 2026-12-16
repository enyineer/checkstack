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
/** Read gate of the tab: `{ procedure }` of the tab's main multi-stream read. The tab shows when the user holds its rule globally OR any team grant on the stream type (the multi-stream reads are `listFilter` scoped, so a team grant on one stream is enough). */
gate: Gate;
/** Optional hook returning the count shown on the tab: what the tab shows in the selected time range (`total`, plus `problems` for the red "1/4" look). It must be ONE cheap, set-based read over the covered streams (a plugin's `count*AcrossStreams`). The shell calls it for EVERY readable tab on page load, not only the open one, so each tab shows its number up front: keep it a COUNT, never a row read. Return `undefined` while loading. */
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

### `plugin.telemetry.stream-system-links`

The "Linked systems" section of a stream's Settings tab (log, metric and trace streams). Telemetry owns the contract; the catalog plugin fills it with its system picker, so the stream plugins never import another domain frontend.

- Export: `StreamSystemLinksSlot` from `@checkstack/telemetry-common`
- Defined in: `core/telemetry-common/src/system-links-slot.ts`
- Context: `StreamSystemLinksSlotContext`

Context (`StreamSystemLinksSlotContext`):

```ts
/** Seed-once discriminator (the stream id). The filler seeds its draft from `savedSystemIds` once per key. Load the links query with `gcTime: 0` so a stale-while-revalidate entry cannot race the one-shot seed. */
streamKey: string;
/** The stream's saved linked system ids, `undefined` while loading. */
savedSystemIds: string[] | undefined;
/** Persist the new full link set (the plugin's gated `setSystemLinks`). */
onSave: (systemIds: string[]) => void;
/** True while the plugin's save mutation is in flight. */
saving: boolean;
/** The mutation's `allowed` verdict; false renders the section read-only. */
canManage: boolean;
/** Observed service names feeding the suggestion chips. */
suggestions?: StreamSystemLinksSuggestions;
/** The caller holds the stream plugin's global manage rule (may link any readable system); otherwise the picker offers only manageable systems. */
allowAnyReadable?: boolean;
/** The stream's qualified resource type (e.g. `logstream.stream`), for the access notes. */
accessResourceType?: string;
/** Section title. Defaults to "Linked systems". */
title?: string;
/** Plugin-specific wording for what the links mean. */
description: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { StreamSystemLinksSlot } from "@checkstack/telemetry-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(StreamSystemLinksSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: StreamSystemLinksSlotContext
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
