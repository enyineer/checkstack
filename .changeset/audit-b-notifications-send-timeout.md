---
"@checkstack/notification-backend-api": minor
"@checkstack/notification-backstage-backend": patch
"@checkstack/notification-telegram-backend": patch
---

A chat service that never answers no longer holds up a page.

Every `send` and `sendDigest` of a channel ends after 75 seconds at the latest and is then repeated. Requests to Backstage and Telegram end after 15 seconds.
