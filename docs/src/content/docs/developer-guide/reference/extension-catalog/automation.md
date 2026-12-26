---
title: "Extension catalog: automation"
description: "Slots and extension points defined by the automation plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/automation-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `automation.entity-links`

Contribution point for showing entity references (artifact keys, run subjects) as named links on automation pages.

- Export: `AutomationEntityLinkSlot` from `@checkstack/automation-common`
- Defined in: `core/automation-common/src/entity-link-slot.ts`
- Context: `undefined`
- Metadata: `AutomationEntityLinkMetadata`

Metadata (`AutomationEntityLinkMetadata`, extends SlotOrdering):

```ts
buildLinkResolvers: (ctx: AutomationEntityLinkContext) => Partial<Record<EntityRefKind, AutomationEntityLinkResolver>>;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { AutomationEntityLinkSlot } from "@checkstack/automation-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(AutomationEntityLinkSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { buildLinkResolvers }, // required fields of AutomationEntityLinkMetadata
});
```
