---
title: "Extension catalog: notification-backend-api"
description: "Slots and extension points defined by the notification-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/notification-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `notification.acknowledgeAction`

Register an acknowledge action a notification can offer as a button, executed as the clicking user.

- Export: `notificationAcknowledgeActionExtensionPoint` from `@checkstack/notification-backend-api`
- Defined in: `core/notification-backend-api/src/acknowledge.ts`
- Interface: `NotificationAcknowledgeActionExtensionPoint`

Interface (`NotificationAcknowledgeActionExtensionPoint`):

```ts
register<TParams>(action: NotificationAcknowledgeAction<TParams>): void;
```

Usage:

```ts
import { notificationAcknowledgeActionExtensionPoint } from "@checkstack/notification-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationAcknowledgeActionExtensionPoint).register(action); // action: NotificationAcknowledgeAction<TParams>
```

### `notification.audience`

Register an audience sink that receives the resolved audience of a notification.

- Export: `notificationAudienceExtensionPoint` from `@checkstack/notification-backend-api`
- Defined in: `core/notification-backend-api/src/audience.ts`
- Interface: `NotificationAudienceExtensionPoint`

Interface (`NotificationAudienceExtensionPoint`):

```ts
register(sink: NotificationAudienceSink): void;
```

Usage:

```ts
import { notificationAudienceExtensionPoint } from "@checkstack/notification-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationAudienceExtensionPoint).register(sink); // sink: NotificationAudienceSink
```

### `notification.follow`

Make a plugin's resources followable and its notifications reach their followers.

- Export: `notificationFollowExtensionPoint` from `@checkstack/notification-backend-api`
- Defined in: `core/notification-backend-api/src/follow.ts`
- Interface: `NotificationFollowExtensionPoint`

Interface (`NotificationFollowExtensionPoint`):

```ts
registerTarget(target: AnyNotificationTarget): void;
registerAlertType(alertType: AlertType): void;
```

Usage:

```ts
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationFollowExtensionPoint).registerTarget(target); // target: AnyNotificationTarget
```

### `notification.resourceAccess`

Register a resolver that decides who may receive or follow notifications about a plugin's resource type. Owned by notification-backend.

- Export: `notificationResourceAccessExtensionPoint` from `@checkstack/notification-backend-api`
- Defined in: `core/notification-backend-api/src/resource-access.ts`
- Interface: `NotificationResourceAccessExtensionPoint`

Interface (`NotificationResourceAccessExtensionPoint`):

```ts
register(resolver: NotificationResourceAccessResolver): void;
```

Usage:

```ts
import { notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(resolver); // resolver: NotificationResourceAccessResolver
```

### `notification.strategy`

Register a notification delivery strategy (email, chat, push, ...).

- Export: `notificationStrategyExtensionPoint` from `@checkstack/notification-backend-api`
- Defined in: `core/notification-backend-api/src/strategy-extension-point.ts`
- Interface: `NotificationStrategyExtensionPoint`

Interface (`NotificationStrategyExtensionPoint`):

```ts
/** Register a notification strategy. The strategy will be namespaced by the plugin's ID automatically. */
register<TConfig, TUserConfig, TLayoutConfig, TTeamAddress = undefined, TPersonalAddress = unknown, >(strategy: NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress >): void;
```

Usage:

```ts
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(notificationStrategyExtensionPoint).register(strategy); // see the signature above
```
