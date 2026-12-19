---
"@checkstack/notification-backend": minor
"@checkstack/backend-api": minor
---

A notification channel that knows who answered (a phone call placed to the recipient) can resolve an acknowledge handle without a chat-account link: `directAcknowledgeServiceRef` runs the stored action as the handle's recipient, with the same replay protection and access checks as a chat button click. `NotificationSendContext` now carries `notificationId` so a strategy can make its delivery idempotent.
