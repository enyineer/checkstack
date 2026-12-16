---
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-teams-backend": patch
"@checkstack/notification-webex-backend": patch
"@checkstack/notification-pushover-backend": patch
"@checkstack/notification-telegram-backend": patch
"@checkstack/notification-gotify-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/backend-api": minor
---

Honors the vendor's rate-limit retry hint on HTTP 429. `parseRetryAfter` in `@checkstack/backend-api` reads a vendor JSON body (Discord `retry_after`, Telegram `parameters.retry_after`) or the `Retry-After` header (seconds or HTTP date), clamps it to 1 second to 1 hour and defaults to 60 seconds. `postJson` returns it as `retryAfterMs` on a 429, and the Slack (webhook and bot), Discord, Microsoft Teams, Webex, Pushover, Telegram, Gotify and webhook strategies pass it on as `NotificationDeliveryResult.retryAfterMs` so the queue waits as long as the vendor asked.
