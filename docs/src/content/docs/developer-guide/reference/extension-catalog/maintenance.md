---
title: "Extension catalog: maintenance"
description: "Slots and extension points defined by the maintenance plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/maintenance-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `maintenance.details`

The end of the maintenance page, under the affected systems: who can manage the maintenance and other facts about it.

- Export: `MaintenanceDetailsSlot` from `@checkstack/maintenance-common`
- Defined in: `core/maintenance-common/src/slots.ts`
- Context: `{ maintenance: MaintenanceWithSystems; }`

Context:

```ts
maintenance: MaintenanceWithSystems;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { MaintenanceDetailsSlot } from "@checkstack/maintenance-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(MaintenanceDetailsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { maintenance: MaintenanceWithSystems; }
});
```
