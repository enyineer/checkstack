---
"@checkstack/notification-backend-api": major
---

@checkstack/notification-backend-api exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `DEFAULT_READ_PRINCIPAL_KINDS`, `ErasedNotificationDigestSendContext`, `IMPORTANCE_EMOJI`, `NOTIFICATION_ACCESS_IDS_PER_CALL`, `RICH_MAX_FIELDS`, `RICH_MAX_SUBJECTS`, `UserNotificationPreference`, `parseNotificationConfig`, `resolveChannelCapabilities`.
- The platform resolves channel capabilities and parses the stored config before it calls your strategy, so a strategy does not need `resolveChannelCapabilities` or `parseNotificationConfig`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
