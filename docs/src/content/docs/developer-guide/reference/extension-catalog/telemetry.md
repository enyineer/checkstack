---
title: "Extension catalog: telemetry"
description: "Slots and extension points defined by the telemetry plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/telemetry-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `telemetry.create-stream`

The "New log stream" dialog, for a page that needs a stream but does not own one (the source editor). Each stream plugin contributes its own dialog, so telemetry never imports a stream plugin.

- Export: `CreateStreamSlot` from `@checkstack/telemetry-common`
- Defined in: `core/telemetry-common/src/create-stream-slot.ts`
- Context: `CreateStreamSlotContext`
- Metadata: `CreateStreamSlotMetadata`

Context (`CreateStreamSlotContext`):

```ts
open: boolean;
onOpenChange: (open: boolean) => void;
/** The stream was created. The dialog closes itself and does not leave the page. */
onCreated: (stream: { id: string; name: string }) => void;
```

Metadata (`CreateStreamSlotMetadata`):

```ts
signal: TelemetrySignal;
/** Who may create one: `{ procedure }` of the plugin's `createStream`. */
gate: Gate;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CreateStreamSlot } from "@checkstack/telemetry-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(CreateStreamSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: CreateStreamSlotContext
  metadata: { signal, gate }, // required fields of CreateStreamSlotMetadata
});
```

### `telemetry.signals-explorer.tab`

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

Metadata (`SignalsExplorerTabMetadata`, extends SlotOrdering):

```ts
/** URL segment of the tab: `/signals/<kind>`. */
kind: string;
/** Tab label, e.g. "Logs". */
label: Text;
/** Filter keys this tab honors; the chip row offers only these. */
supportedFilters: readonly SignalsFilterKey[];
/** Read gate of the tab: `{ procedure }` of the tab's main multi-stream read. The tab shows when the user holds its rule globally OR any team grant on the stream type (the multi-stream reads are `listFilter` scoped, so a team grant on one stream is enough). */
gate: Gate;
/** Optional hook returning the number shown on the tab: the problems in the selected time range ("54 errors"), or how much there is without any. It must be ONE cheap, set-based read over the covered streams (a plugin's `count*AcrossStreams`). The shell calls it for EVERY readable tab on page load, not only the open one, so each tab shows its number up front: keep it a COUNT, never a row read. Return `undefined` while loading. */
useTabCount?: (args: SignalsTabCountArgs) => SignalsTabCount | undefined;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SignalsExplorerTabSlot } from "@checkstack/telemetry-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SignalsExplorerTabSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SignalsExplorerTabContext
  metadata: { kind, label, supportedFilters, gate }, // required fields of SignalsExplorerTabMetadata
});
```

### `telemetry.stream-system-links`

The "Linked systems" section of a stream's Settings tab (log, metric and trace streams). Telemetry owns the contract; the catalog plugin fills it with its system picker, so the stream plugins never import another domain frontend.

- Export: `StreamSystemLinksSlot` from `@checkstack/telemetry-common`
- Defined in: `core/telemetry-common/src/system-links-slot.ts`
- Context: `StreamSystemLinksSlotContext`

Context (`StreamSystemLinksSlotContext`):

```ts
streamId: string;
/** The stored system ids, `undefined` while loading. For the access notes. */
savedSystemIds: string[] | undefined;
/** The system ids on screen, not saved yet. */
systemIds: string[];
/** The new full set, whenever the reader adds or removes a system. */
onSystemIdsChange: (systemIds: string[]) => void;
/** Nothing can be changed now: loading, saving, or not allowed. */
disabled: boolean;
/** The caller may change the links; `false` also says who can. */
canManage: boolean;
/** Observed service names feeding the suggestion chips. */
suggestions?: StreamSystemLinksSuggestions;
/** The caller holds the stream plugin's global manage rule (may link any readable system); otherwise the picker offers only manageable systems. */
allowAnyReadable?: boolean;
/** The stream's qualified resource type (e.g. `logstream.stream`), for the access notes. */
accessResourceType?: string;
/** Section title. Defaults to "Linked systems". */
title?: Text;
/** Plugin-specific wording for what the links mean. */
description: Text;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { StreamSystemLinksSlot } from "@checkstack/telemetry-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(StreamSystemLinksSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: StreamSystemLinksSlotContext
});
```
