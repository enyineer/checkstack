---
title: "Extension catalog: about"
description: "Slots and extension points defined by the about plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/about-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `about.sections`

Render slot for the platform "About Checkstack" page.

- Export: `AboutSectionsSlot` from `@checkstack/about-common`
- Defined in: `core/about-common/src/slots.ts`
- Context: `undefined`
- Metadata: `SlotOrdering`

Metadata (`SlotOrdering`):

```ts
/** Position among the slot's fillers (lower first, default `0`). */
order?: number;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(AboutSectionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (SlotOrdering)
});
```
