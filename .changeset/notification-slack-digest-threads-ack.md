---
"@checkstack/notification-slack-backend": minor
---

Slack notifications gain three optional features. Held notifications arrive as one native Block Kit digest. An Acknowledge button on incident notifications acknowledges as the Slack user who clicked it (set the app's signing secret and Interactivity Request URL). With a bot token and a channel ID, updates of an incident are posted as replies in one thread and a resolved thread is marked with a check mark.
