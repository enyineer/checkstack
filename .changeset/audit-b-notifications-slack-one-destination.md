---
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-frontend": patch
---

Alerts and digests of a Slack channel always go to the same place.

A Slack address with both a webhook URL and a channel ID sent alerts to the channel and digests to the webhook. Now the bot posts both to the channel, and the webhook is used only while no bot token is set. Picking a destination from the list replaces the address you had before.
