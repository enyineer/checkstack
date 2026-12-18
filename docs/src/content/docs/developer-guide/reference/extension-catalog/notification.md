---
title: "Extension catalog: notification"
description: "Slots and extension points defined by the notification plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/notification-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `notification.follow-details`

Extra controls for one alert type inside the Follow menu of one target type (anomaly's per-metric mute list on a system). Contribute with `followDetails`:

- Export: `FollowDetailsSlot` from `@checkstack/notification-common`
- Defined in: `core/notification-common/src/slots.ts`
- Context: `undefined`
- Metadata: `FollowDetailsMetadata`

Metadata (`FollowDetailsMetadata`, extends SlotOrdering):

```ts
alertTypeId: string;
targetTypeId: string;
component: FollowDetailsComponent;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { FollowDetailsSlot } from "@checkstack/notification-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(FollowDetailsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* FollowDetailsMetadata */ },
});
```

### `notification.subject-kind`

Notification subject kinds contributed by the plugins that emit them. A metadata-only slot (nothing is rendered): the chips read `label` and `icon`.

- Export: `SubjectKindSlot` from `@checkstack/notification-common`
- Defined in: `core/notification-common/src/slots.ts`
- Context: `undefined`
- Metadata: `SubjectKindMetadata`

Metadata (`SubjectKindMetadata`, extends SubjectKindRenderer, SlotOrdering):

```ts
/** The qualified kind the extension renders, e.g. `catalog.system`. */
kind: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SubjectKindSlot } from "@checkstack/notification-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SubjectKindSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* SubjectKindMetadata */ },
});
```
