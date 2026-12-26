---
"@checkstack/notification-backend": minor
"@checkstack/notification-backend-api": minor
"@checkstack/notification-common": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-teams-backend": patch
"@checkstack/notification-telegram-backend": patch
"@checkstack/notification-webex-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/notification-gotify-backend": patch
"@checkstack/notification-pushover-backend": patch
"@checkstack/notification-smtp-backend": patch
"@checkstack/notification-backstage-backend": patch
---

A notification a channel could not take is sent again.

When a channel is down or asks to slow down, the message is repeated after 15 seconds, one minute and five minutes, or later when the channel says so. A failure another try cannot fix (a wrong token, a deleted channel, a person who blocked the bot) is not repeated. A message that a newer one has overtaken is dropped, so "down" never arrives after "recovered". Every try is a row under Delivery attempts, and the delivery failed event says with `willRetry` whether another try follows.

For channel authors: return `failure` (`failureOfStatus({ status })` maps an HTTP status) and `retryAfterMs`. `postJson` returns both.
