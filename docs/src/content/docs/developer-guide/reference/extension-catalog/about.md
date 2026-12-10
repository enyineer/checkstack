---
title: "Extension catalog: about"
description: "Slots and extension points defined by the about plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/about-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `plugin.about.sections`

Render slot for the platform "About Checkstack" page.

- Export: `AboutSectionsSlot` from `@checkstack/about-common`
- Defined in: `core/about-common/src/slots.ts`
- Context: `undefined`
- Metadata: `{ priority?: number }`

Metadata:

```ts
priority?: number;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(AboutSectionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* { priority?: number } */ },
});
```
