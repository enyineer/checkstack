---
title: "Send a team's alerts to a shared channel"
description: "Add a Slack, Discord or Telegram channel, a webhook, a shared mailbox or a Backstage group to a team, verify it with a code and choose what the team follows."
---

A team channel sends a team's alerts to one shared place, such as the team's Slack channel or its on-call mailbox, instead of to each person. You set it up once as a team manager, and the team follows systems, groups and incidents the way a person does. The channel only ever receives alerts about things the team itself can see.

## Before you start

- You manage the team (Settings > Teams and access > Teams lists your teams), or you hold the notification admin rule.
- An admin has turned on at least one delivery channel that serves teams under Settings > Organization > Notification routing. Webhook, Slack, Discord, Telegram, email and Backstage can serve teams.

## Add a channel

Adding a channel is a short setup on its own page. Each step opens when the one before it is done, and the button at the bottom always names what happens next.

1. Open **Settings > Teams and access > Teams** and select the team.
2. Under **Channels**, click **New channel**.
3. **Type**: choose where the alerts go, for example Slack or a webhook. Only the types an admin turned on for teams are offered.
4. **Destination**: give the channel a name (for example `#payments-alerts`) and fill in the address, or pick it from the list when the type can search for destinations. The instructions above the form say where to find the address, for example the incoming webhook URL of a Slack channel. Click **Send code**. Checkstack adds the channel and posts a 6-digit code to it.
5. **Verify**: type the code and click **Confirm channel**. If the code did not arrive or expired, click **Send again** (it waits a few seconds between sends).
6. **Delivery**: choose instant delivery or a digest and any quiet hours, then click **Save**. You return to the team page.

If you leave the page after the code was sent, the channel stays on the team page as **Waiting for code**. Open it with **Edit** to finish.

For Backstage, search for the team's group in the picker (it lists the groups of the Backstage catalog) or type its name in the catalog, for example `group:default/payments`. Backstage delivers each alert, and the code, to the inbox of every member of the group.

For Slack and Discord, a picker lists the workspace's or server's channels when an admin configured the bot (Slack: the bot token with `channels:read`; Discord: the bot token and the server ID). Pick the channel and you need no webhook: the bot posts there, so invite it to the channel first. Without the bot, paste the channel's webhook URL. A picked channel replaces the address you had before. When a Slack address has both a webhook URL and a channel ID, the bot posts alerts and digests to the channel; the webhook is used only while no bot token is set. Microsoft Teams channels use the Webhook type with a Teams Workflows webhook URL.

The channel receives nothing until it is verified. A Slack team channel needs an address like this:

```json
{
  "webhookUrl": "https://hooks.slack.com/services/T000/B000/XXXX",
  "channelId": "C0123456789"
}
```

> [!NOTE]
> A team can ask for at most 5 codes per minute. If a code expires or you typed it wrong too often, click **Send again** under **Verify**.

## Edit a channel

Click the pencil next to a channel. The edit page has the same sections as adding one, without the type, which cannot change. Rename the channel, change its address, set its delivery, or turn it off under **Status**. Secret fields such as a webhook URL are not shown: leave them blank to keep the stored value. When you change the address a secret is sent to, enter the secret again. When you pick a channel from the list instead, the stored webhook URL is removed. A changed address makes the channel unverified again: the button reads **Save and send code**, Checkstack posts a new code to the new address, and the channel receives nothing until you confirm it under **Verify**, the same as when you added it.

To stop a channel for good, click the trash icon next to it on the team page.

## Schedule a channel

Each channel has its own schedule, with the same choices you have for your personal channels:

- **Instantly**: every alert right away.
- **Hourly digest** or **Daily digest**: alerts are collected and posted as one summary at the start of each hour, or once a day at the time you pick.
- **Quiet hours**: alerts during the window are held and posted as one summary when it ends. **Always deliver critical alerts** lets critical alerts through anyway.

The channel's row on the team page shows the schedule, how many alerts are waiting for the next digest and when it last delivered.

## Choose what the team follows

Open the **Follow** menu on a system, group, incident, health check or satellite. Under **Follow for a team**, check the team. The team's channels now receive that item's alerts. A team that follows a group also hears about the group's systems, the same as a person.

The **Following** card on the team page lists what the team follows and mutes. Click **Unfollow** or **Unmute** to remove an entry.

A team cannot follow "everything". It follows concrete things, so that its channels only receive what the team owns or watches.

## What the channel receives

- Only alerts about objects the team can read through its grants. Everyone in the shared channel sees these alerts, so they are never wider than what the team can see.
- Alert types that need an extra rule (for example anomaly alerts) only while at least one current manager of the team holds that rule.
- Alerts on the channel's schedule: right away, or held for its digest or until its quiet hours end.
- Updates of an incident or maintenance as one thread where the channel type supports threads.
- An **Acknowledge** button where the alert offers one and the channel type supports buttons (Slack, Discord, Telegram, once an admin configured buttons for it). Digests carry no buttons.

The team's managers and notification admins edit the channels and what the team follows. Other members of the team see both cards read-only.

## Acknowledge from a team channel

A click on **Acknowledge** in a shared channel acts as the Checkstack user linked to the clicking chat account, with that person's own permissions. The first time, the button replies privately with a link. Open it signed in to Checkstack and confirm the chat account is yours, then click the button again: the reply names you and shows a code that only your account can enter. Enter it, and later clicks act as you (see [Acknowledge from chat](/checkstack/user-guide/guides/acknowledge-from-chat/)). Each chat account has its own code limit, so one person clicking repeatedly never blocks the others in the channel.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **Waiting for code** | Click the pencil, then **Send code** in the bar at the bottom, and type the code you receive in the channel. |
| **Not available** | An admin turned the delivery channel off. Ask them to turn it on under Settings > Organization > Notification routing. |
| **Not working** | The last delivery failed; the reason stands next to it. Check the address (a deleted Slack webhook returns 404), then edit the channel and enter the right address. |
| Checking a team under **Follow for a team** fails | The team cannot read the item, or the alert type needs a rule no manager of the team holds. Give the team a grant on the item first. |

## Related

- [Teams and access](/checkstack/user-guide/concepts/teams-and-access/)
- [Notifications](/checkstack/user-guide/concepts/notifications/)
- [Set quiet hours and digests](/checkstack/user-guide/guides/quiet-hours-and-digests/)
