---
title: "Extension catalog: incident"
description: "Slots and extension points defined by the incident plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/incident-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `incident.details`

Slot for extending incident detail views. Plugins can add additional content or actions to incident details.

- Export: `IncidentDetailsSlot` from `@checkstack/incident-common`
- Defined in: `core/incident-common/src/slots.ts`
- Context: `{ incident: IncidentWithSystems; }`

Context:

```ts
incident: IncidentWithSystems;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { IncidentDetailsSlot } from "@checkstack/incident-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(IncidentDetailsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { incident: IncidentWithSystems; }
});
```
