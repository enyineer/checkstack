---
"@checkstack/backend-api": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-common": patch
"@checkstack/notification-slack-backend": minor
"@checkstack/notification-discord-backend": minor
---

Pick a Slack or Discord team channel from a list.

- `NotificationTeamDestination` gains `canList({ strategyConfig })`; the picker is offered only when the strategy can list with its current config. A list option now fills `Partial<TTeamAddress>`, merged into what the manager typed. A failing `list` shows an empty picker instead of an error.
- Slack: with the admin's bot token (`channels:read`, `groups:read`), team managers pick a channel from the workspace's list. A team address may now be a channel only; the bot posts to it (alerts, threads and digests).
- Discord: new optional admin fields **Bot token** and **Server ID**. Team managers pick a text or announcement channel from the server's list and the bot posts there (alerts, resolution edits and digests).
- Read-only team members no longer receive the stored team channel address.
- Microsoft Teams does not serve team channels (Graph cannot post to a channel as an application); use the Webhook channel with a Teams Workflows webhook.
