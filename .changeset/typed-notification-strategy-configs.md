---
"@checkstack/backend-api": major
"@checkstack/notification-backend": patch
---

Notification strategy configs are parsed through the strategy's own schemas before a typed strategy function runs, and stored digest payloads are parsed instead of cast.

- New `defineNotificationStrategy` erases a strategy at the registry boundary: the erased `send`, `sendDigest`, `interactions` and `oauth` parse the strategy, user and layout configs through the strategy's versioned schemas first, so a strategy never receives a config that does not match its schema. A config that no longer parses fails the delivery with `NotificationConfigInvalidError` (field paths only). `notificationStrategyExtensionPoint.register` calls it for you; strategy plugins need no change.
- The notification backend's strategy config accessors take the strategy (`getStrategyConfig({ strategy })`) and infer the config type from its schema instead of a caller-chosen type parameter.
- A digest item held by an older release whose stored payload no longer matches the payload schema is logged and skipped instead of being sent malformed; a digest with no readable item is dropped.

BREAKING CHANGES:
- `RegisteredNotificationStrategy` is no longer generic; it is the erased form (`ErasedNotificationStrategy` plus `qualifiedId` / `ownerPluginId` / `accessRuleId`). Use `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig>` for typed definitions.
- `NotificationStrategyRegistry.register` takes the erased strategy returned by `defineNotificationStrategy`.
