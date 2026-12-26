---
"@checkstack/notification-telegram-backend": minor
---

Telegram renders digests as one native message, replies in the incident thread (with a fallback to a new message when the original is gone) and can show an Acknowledge button. The button is verified with a new optional `webhookSecret` admin setting (see the admin instructions for the one-time `setWebhook` call).
