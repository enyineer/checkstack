---
"@checkstack/notification-backend": patch
"@checkstack/backend": patch
"@checkstack/backend-api": minor
---

One delivery channel with unreadable settings no longer stops all notifications.

Settings that cannot be decrypted or no longer fit the channel now affect that channel only. The others keep sending, and the channel is shown as failing with the reason, so an administrator can save it again.

For plugin authors: `config.getMany` takes `onUnreadable`, which is told about a broken row instead of failing the call.
