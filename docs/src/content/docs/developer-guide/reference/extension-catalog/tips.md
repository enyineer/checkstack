---
title: "Extension catalog: tips"
description: "Slots and extension points defined by the tips plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/tips-backend`, `@checkstack/tips-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `tips.tour.chapters`

Plugins contribute tour chapters here by declaring `tour: { contribution, stepDone? }` on `createFrontendPlugin` (the extension, `<pluginId>.tour`, is built for them). The tips frontend owns the panel, the Home welcome card, the "new for you" prompt and the help menu; it never imports the plugins that fill the slot.

- Export: `TourChaptersSlot` from `@checkstack/tips-common`
- Defined in: `core/tips-common/src/tour-slot.ts`
- Context: `undefined`
- Metadata: `TourChaptersMetadata`

Metadata (`TourChaptersMetadata`):

```ts
contribution: TourContribution;
/** Optional done detection, keyed `<chapterId>/<stepId>`. Each value is a React hook (called from a per-step component, so the hook count is stable) returning true when the step is really done, false when not yet, and `undefined` while unknown. Keep these on queries the page already makes. */
stepDone?: Record<string, () => boolean | undefined>;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TourChaptersSlot } from "@checkstack/tips-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TourChaptersSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* TourChaptersMetadata */ },
});
```

## Backend extension points

### `tips.tourChapters`

Contribute welcome-tour chapters so the assistant can list and explain them.

- Export: `tourChapterExtensionPoint` from `@checkstack/tips-backend`
- Defined in: `core/tips-backend/src/extension-points.ts`
- Interface: `TourChapterExtensionPoint`

Interface (`TourChapterExtensionPoint`):

```ts
register(contribution: TourContribution): void;
```

Usage:

```ts
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(tourChapterExtensionPoint).register(/* contribution: TourContribution */);
```
