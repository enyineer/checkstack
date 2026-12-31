---
title: "Extension catalog: logstream"
description: "Slots and extension points defined by the logstream plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/logstream-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `logstream.event-detail`

Slot inside the EXPANDED log-event row (Explore tab detail block). Fillers add per-event actions or context - e.g. tracestream-frontend contributes a "View trace" jump when the event carries a `traceId`. Fillers MUST self-hide (render null) when they have nothing to offer for the event; the host mounts every filler for every expanded event.

- Export: `LogEventDetailSlot` from `@checkstack/logstream-common`
- Defined in: `core/logstream-common/src/slots.ts`
- Context: `{ /** The expanded log event (already loaded by the host row). */ event: LogEvent; }`

Context:

```ts
/** The expanded log event (already loaded by the host row). */
event: LogEvent;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { LogEventDetailSlot } from "@checkstack/logstream-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(LogEventDetailSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```
