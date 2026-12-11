---
title: "Send a team's alerts to a shared channel"
description: "Add a Slack, Discord or Telegram channel, a webhook, a shared mailbox or a Backstage group to a team, verify it with a code and choose what the team follows."
---

A team channel sends a team's alerts to one shared place, such as the team's Slack channel or its on-call mailbox, instead of to each person. You set it up once as a team manager, and the team follows systems, groups and incidents the way a person does. The channel only ever receives alerts about things the team itself can see.

## Before you start

- You manage the team (Settings > Teams and access > Teams lists your teams), or you hold the notification admin rule.
- An admin has turned on at least one delivery channel that serves teams under Settings > Notifications. Webhook, Slack, Discord, Telegram, email and Backstage can serve teams.

## Add a channel

1. Open **Settings > Teams and access > Teams** and select the team.
2. Under **Channels**, click **Add channel**.
3. Choose the type, give the channel a name (for example `#payments-alerts`) and fill in the address. The instructions next to the form say where to find it, for example the incoming webhook URL of a Slack channel.
4. Click **Add and send code**. Checkstack posts a 6-digit code to the channel.
5. Type the code in the field under the channel and click **Verify**.

For Backstage, search for the team's group in the picker (it lists the groups of the Backstage catalog) or type its entity ref, for example `group:default/payments`. Backstage delivers each alert, and the code, to the inbox of every member of the group.

The channel receives nothing until it is verified. A Slack team channel needs an address like this:

```json
{
  "webhookUrl": "https://hooks.slack.com/services/T000/B000/XXXX",
  "channelId": "C0123456789"
}
```

> [!NOTE]
> A team can ask for at most 5 codes per minute. If a code expires or you typed it wrong too often, click **Send again**.

Changing a channel's address (through the API or the AI assistant) makes it unverified again, so the new address has to prove it is reachable before it receives alerts.

## Choose what the team follows

Open the **Follow** menu on a system, group, incident, health check or satellite. Under **Follow for a team**, check the team. The team's channels now receive that item's alerts. A team that follows a group also hears about the group's systems, the same as a person.

The **Following** card on the team page lists what the team follows and mutes. Click **Unfollow** or **Unmute** to remove an entry.

A team cannot follow "everything". It follows concrete things, so that its channels only receive what the team owns or watches.

## What the channel receives

- Only alerts about objects the team can read through its grants. Everyone in the shared channel sees these alerts, so they are never wider than what the team can see.
- Alert types that need an extra rule (for example anomaly alerts) only while at least one current manager of the team holds that rule.
- Every alert right away. Quiet hours and digests apply to people, not to teams.
- Updates of an incident or maintenance as one thread where the channel type supports threads.

Team channels are visible only to the team's managers and to notification admins. Members of the team see the alerts in the shared channel itself.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **Waiting for code** | Click **Send code** and type the code you receive in the channel. |
| **Unavailable** | An admin turned the delivery channel off. Ask them to turn it on under Settings > Notifications. |
| **Failing** with an error | The last delivery failed. Check the address (a deleted Slack webhook returns 404), then remove the channel and add it again with the right address. |
| Checking a team under **Follow for a team** fails | The team cannot read the item, or the alert type needs a rule no manager of the team holds. Give the team a grant on the item first. |

## Related

- [Teams and access](/checkstack/user-guide/concepts/teams-and-access/)
- [Notifications](/checkstack/user-guide/concepts/notifications/)
- [Set quiet hours and digests](/checkstack/user-guide/guides/quiet-hours-and-digests/)
