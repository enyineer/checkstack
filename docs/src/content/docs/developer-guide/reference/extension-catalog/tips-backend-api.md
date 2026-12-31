---
title: "Extension catalog: tips-backend-api"
description: "Slots and extension points defined by the tips-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/tips-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `tips.tourChapter`

Contribute welcome-tour chapters so the assistant can list and explain them.

- Export: `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`
- Defined in: `core/tips-backend-api/src/index.ts`
- Interface: `TourChapterExtensionPoint`

Interface (`TourChapterExtensionPoint`):

```ts
register(contribution: TourContribution): void;
```

Usage:

```ts
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(tourChapterExtensionPoint).register(contribution); // contribution: TourContribution
```
