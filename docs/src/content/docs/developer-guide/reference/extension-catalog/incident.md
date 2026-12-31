---
title: "Extension catalog: incident"
description: "Slots and extension points defined by the incident plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/incident-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `incident.actions`

Buttons in the header of the incident page: something to do about this incident right now ("Alert the people on call").

- Export: `IncidentActionsSlot` from `@checkstack/incident-common`
- Defined in: `core/incident-common/src/slots.ts`
- Context: `{ incident: IncidentWithSystems; }`

Context:

```ts
incident: IncidentWithSystems;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { IncidentActionsSlot } from "@checkstack/incident-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(IncidentActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { incident: IncidentWithSystems; }
});
```

### `incident.details`

The end of the incident page, under the affected systems: who can manage the incident and other facts about it. For a button use `IncidentActionsSlot`.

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
