---
title: "Extension catalog: maintenance"
description: "Slots and extension points defined by the maintenance plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/maintenance-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `plugin.maintenance.details`

Slot for extending maintenance detail views. Plugins can add additional content or actions to maintenance details.

- Export: `MaintenanceDetailsSlot` from `@checkstack/maintenance-common`
- Defined in: `core/maintenance-common/src/slots.ts`
- Context: `{ maintenance: MaintenanceWithSystems; }`

Context:

```ts
maintenance: MaintenanceWithSystems;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { MaintenanceDetailsSlot } from "@checkstack/maintenance-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(MaintenanceDetailsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { maintenance: MaintenanceWithSystems; }
});
```
