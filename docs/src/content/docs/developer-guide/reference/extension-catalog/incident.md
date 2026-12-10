---
title: "Extension catalog: incident"
description: "Slots and extension points defined by the incident plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/incident-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `plugin.incident.details`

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { IncidentDetailsSlot } from "@checkstack/incident-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(IncidentDetailsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { incident: IncidentWithSystems; }
});
```

### `plugin.incident.status`

Slot for adding custom status indicators to incidents. Can be used to show external integrations, alerts, etc.

- Export: `IncidentStatusSlot` from `@checkstack/incident-common`
- Defined in: `core/incident-common/src/slots.ts`
- Context: `{ incident: IncidentWithSystems; }`

Context:

```ts
incident: IncidentWithSystems;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { IncidentStatusSlot } from "@checkstack/incident-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(IncidentStatusSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { incident: IncidentWithSystems; }
});
```
