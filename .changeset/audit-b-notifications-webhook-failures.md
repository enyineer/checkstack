---
"@checkstack/notification-backend-api": minor
"@checkstack/notification-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/notification-gotify-backend": patch
"@checkstack/notification-backstage-backend": patch
---

Webhook channels fail more calmly.

- A short DNS problem no longer loses the message: the send is repeated like any other network failure. An address that is refused is not repeated.
- Log lines about a refused webhook name only its host, not the whole address.
- An answer from a webhook, Gotify or Backstage server is read only up to a limit.

For channel authors: a failed `validateWebhookUrl` now carries `failure`, to pass on in your result. New helpers: `urlHostForLog` and `readErrorText`. `createWebhookFetch` takes `maxResponseBytes` (default 1 MiB).
