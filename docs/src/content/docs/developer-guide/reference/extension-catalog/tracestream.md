---
title: "Extension catalog: tracestream"
description: "Slots and extension points defined by the tracestream plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/tracestream-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `tracestream.trace-correlations`

Slot on the trace detail view (below the waterfall) for OTHER signals to surface data correlated with the open trace - e.g. logstream-frontend contributes the log events sharing the trace id. Fillers MUST self-hide (render null) when they find nothing; the host mounts every filler for every open trace.

- Export: `TraceCorrelationsSlot` from `@checkstack/tracestream-common`
- Defined in: `core/tracestream-common/src/slots.ts`
- Context: `{ /** Trace stream the trace was opened from. */ streamId: string; /** W3C trace id (32 lowercase hex chars). */ traceId: string; /** Start of the trace's span window. */ startTs: Date; /** End of the trace's span window (last observed span). */ endTs: Date; /** Service name of the trace's root span. */ rootServiceName: string; }`

Context:

```ts
/** Trace stream the trace was opened from. */
streamId: string;
/** W3C trace id (32 lowercase hex chars). */
traceId: string;
/** Start of the trace's span window. */
startTs: Date;
/** End of the trace's span window (last observed span). */
endTs: Date;
/** Service name of the trace's root span. */
rootServiceName: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { TraceCorrelationsSlot } from "@checkstack/tracestream-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TraceCorrelationsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```
