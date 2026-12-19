---
"@checkstack/backend-api": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-discord-backend": minor
"@checkstack/notification-slack-backend": minor
"@checkstack/notification-teams-backend": minor
"@checkstack/notification-telegram-backend": minor
"@checkstack/notification-smtp-backend": minor
"@checkstack/notification-webhook-backend": minor
"@checkstack/notification-pushover-backend": minor
"@checkstack/notification-gotify-backend": minor
"@checkstack/notification-webex-backend": minor
"@checkstack/notification-backstage-backend": minor
---

Render notifications natively and safely on every channel from one shared model.

- `NotificationPayload` gains optional `fields`, `source`, `timestamp` and `imageUrl`. `toRichNotification` and the escaping helpers in `@checkstack/notification-backend` validate and bound them once.
- Discord: severity-coloured embed, linked title, fields, footer, timestamp and `allowed_mentions` none.
- Slack: Block Kit with fallback text and neutralised `<!channel>`.
- Teams: Adaptive Card with facts and an action button.
- Telegram: HTML parse mode, bold title, severity emoji, inline link button, previews off, 4096 limit.
- Email: facts table, source / time line, image, http(s)-only links, safe `From` and subject headers, full plain-text part.
- Webhook: additive optional `source`, `fields`, `occurredAt`, `imageUrl` (version stays 1).
- Pushover, Gotify, Webex, Backstage: same content within each service's limits.
