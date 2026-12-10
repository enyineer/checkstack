---
title: "Extension catalog: notification"
description: "Slots and extension points defined by the notification plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/notification-backend`, `@checkstack/notification-frontend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `notification.subject-kind`

Notification subject kinds contributed by the plugins that emit them. A metadata-only slot (nothing is rendered): the chips read `label` and `icon`.

- Export: `SubjectKindSlot` from `@checkstack/notification-frontend`
- Defined in: `core/notification-frontend/src/components/SubjectKinds.ts`
- Context: `undefined`
- Metadata: `SubjectKindMetadata`

Metadata (`SubjectKindMetadata`, extends SubjectKindRenderer):

```ts
/** The qualified kind the extension renders, e.g. `catalog.system`. */
kind: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SubjectKindSlot } from "@checkstack/notification-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SubjectKindSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* SubjectKindMetadata */ },
});
```

### `notification.subscription-sub-controls`

Sub-control panels for subscription rows. A metadata-only slot: the row looks the panel up by spec id and renders it. Build the metadata with `subscriptionSubControls` so the panel is checked against the spec's resource type.

- Export: `SubscriptionSubControlsSlot` from `@checkstack/notification-frontend`
- Defined in: `core/notification-frontend/src/components/SubscriptionSubControls.ts`
- Context: `undefined`
- Metadata: `SubscriptionSubControlsMetadata`

Metadata (`SubscriptionSubControlsMetadata`):

```ts
/** The subscription spec the panel belongs to. */
specId: string;
/** The panel, rendered inside the spec's row when the user expands it. */
component: SubscriptionSubControlsComponent<unknown>;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SubscriptionSubControlsSlot } from "@checkstack/notification-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SubscriptionSubControlsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* SubscriptionSubControlsMetadata */ },
});
```

## Backend extension points

### `notification.audience`

Register an audience sink that receives the resolved audience of a notification.

- Export: `notificationAudienceExtensionPoint` from `@checkstack/notification-backend`
- Defined in: `core/notification-backend/src/audience.ts`
- Interface: `NotificationAudienceExtensionPoint`

Interface (`NotificationAudienceExtensionPoint`):

```ts
register(sink: NotificationAudienceSink): void;
```

Usage:

```ts
import { notificationAudienceExtensionPoint } from "@checkstack/notification-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(notificationAudienceExtensionPoint).register(/* sink: NotificationAudienceSink */);
```

### `notification.resourceAccess`

Register a resolver that decides who may receive or subscribe to notifications about a plugin's resource type.

- Export: `notificationResourceAccessExtensionPoint` from `@checkstack/notification-backend`
- Defined in: `core/notification-backend/src/resource-access.ts`
- Interface: `NotificationResourceAccessExtensionPoint`

Interface (`NotificationResourceAccessExtensionPoint`):

```ts
register(resolver: NotificationResourceAccessResolver): void;
```

Usage:

```ts
import { notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(/* resolver: NotificationResourceAccessResolver */);
```

### `notification.strategy`

Register a notification delivery strategy (email, chat, push, ...).

- Export: `notificationStrategyExtensionPoint` from `@checkstack/notification-backend`
- Defined in: `core/notification-backend/src/index.ts`
- Interface: `NotificationStrategyExtensionPoint`

Interface (`NotificationStrategyExtensionPoint`):

```ts
/** Register a notification strategy. The strategy will be namespaced by the plugin's ID automatically. */
register<TConfig, TUserConfig, TLayoutConfig>(strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig>): void;
```

Usage:

```ts
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(notificationStrategyExtensionPoint).register(/* strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig> */);
```

### `notification.subscription`

Declare a notification subscription spec the plugin owns, once from its init.

- Export: `notificationSubscriptionExtensionPoint` from `@checkstack/notification-backend`
- Defined in: `core/notification-backend/src/subscription-spec-contributions.ts`
- Interface: `NotificationSubscriptionExtensionPoint`

Interface (`NotificationSubscriptionExtensionPoint`):

```ts
register<TResource>(spec: NotificationSubscriptionSpec<TResource>): void;
```

Usage:

```ts
import { notificationSubscriptionExtensionPoint } from "@checkstack/notification-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(notificationSubscriptionExtensionPoint).register(/* spec: NotificationSubscriptionSpec<TResource> */);
```
