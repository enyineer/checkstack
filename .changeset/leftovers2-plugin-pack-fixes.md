---
"@checkstack/notification-discord-backend": patch
"@checkstack/integration-webhook-common": patch
---

The Discord server ID setting is bounded to 20 characters, and the webhook integration plugin has a display title ("Webhook"), so both pass plugin-pack validation.
