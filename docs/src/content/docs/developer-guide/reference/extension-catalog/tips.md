---
title: "Extension catalog: tips"
description: "Slots and extension points defined by the tips plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/tips-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `tips.tour.chapters`

Plugins contribute tour chapters here with `defineTourChapters` (the extension is `<pluginId>.tour`). The tips frontend owns the panel, the Home welcome card, the "new for you" prompt and the help menu; it never imports the plugins that fill the slot.

- Export: `TourChaptersSlot` from `@checkstack/tips-common`
- Defined in: `core/tips-common/src/tour-slot.ts`
- Context: `undefined`
- Metadata: `TourChaptersMetadata`

Metadata (`TourChaptersMetadata`, extends SlotOrdering):

```ts
contribution: TourContribution;
/** Optional done detection, keyed `<chapterId>/<stepId>`. Each value is a React hook (called from a per-step component, so the hook count is stable) returning true when the step is really done, false when not yet, and `undefined` while unknown. Keep these on queries the page already makes. */
stepDone?: Record<string, () => boolean | undefined>;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { TourChaptersSlot } from "@checkstack/tips-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TourChaptersSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { contribution }, // required fields of TourChaptersMetadata
});
```
