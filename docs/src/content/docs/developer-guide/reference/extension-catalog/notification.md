---
title: "Extension catalog: notification"
description: "Slots and extension points defined by the notification plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/notification-backend`, `@checkstack/notification-frontend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `notification.follow-details`

Extra controls for one alert type inside the Follow menu of one target type (anomaly's per-metric mute list on a system). Contribute with `followDetails`:

- Export: `FollowDetailsSlot` from `@checkstack/notification-frontend`
- Defined in: `core/notification-frontend/src/components/follow/followDetails.ts`
- Context: `undefined`
- Metadata: `FollowDetailsMetadata`

Metadata (`FollowDetailsMetadata`):

```ts
alertTypeId: string;
targetTypeId: string;
component: FollowDetailsComponent;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { FollowDetailsSlot } from "@checkstack/notification-frontend";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(FollowDetailsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* FollowDetailsMetadata */ },
});
```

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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationAudienceExtensionPoint).register(/* sink: NotificationAudienceSink */);
```

### `notification.follow`

Make a plugin's resources followable and its notifications reach their followers.

- Export: `notificationFollowExtensionPoint` from `@checkstack/notification-backend`
- Defined in: `core/notification-backend/src/follow-contributions.ts`
- Interface: `NotificationFollowExtensionPoint`

Interface (`NotificationFollowExtensionPoint`):

```ts
registerTarget(target: AnyNotificationTarget): void;
registerAlertType(alertType: AlertType): void;
```

Usage:

```ts
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationFollowExtensionPoint).registerTarget(/* target: AnyNotificationTarget */);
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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
register<TConfig, TUserConfig, TLayoutConfig, TTeamAddress = undefined>(strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress>): void;
```

Usage:

```ts
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationStrategyExtensionPoint).register(/* strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress> */);
```
