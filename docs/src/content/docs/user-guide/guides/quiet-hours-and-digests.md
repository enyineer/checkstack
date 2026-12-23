---
title: "Set quiet hours and digests"
description: "Hold notifications on your Slack, Discord, Telegram, Teams and email channels during the night and get one summary when quiet hours end."
---

Not every notification needs to wake you up. Quiet hours hold the non-critical ones on your external channels and send them as **one digest** when the window ends. You can also put a channel on an hourly or daily digest so it never sends more than one message per period.

The schedule belongs to you. It only changes how you are reached on your own channels, and it never touches what other people receive.

## What it does

- Your in-app inbox and bell always show every notification right away. Only external channels (Slack, Discord, Telegram, Teams, email, and so on) are scheduled.
- During quiet hours, non-critical notifications are held. When the window ends you get one digest per channel, rendered natively (Block Kit in Slack, an embed in Discord, an Adaptive Card in Teams, a formatted message in Telegram, an email).
- A channel in **hourly** or **daily** mode collects notifications and sends one digest at the start of the next hour, or at the time you pick each day.
- **Critical** notifications skip quiet hours and digests by default, so a real outage still reaches you.

> [!NOTE]
> A digest shows the most important and most recent items, up to 25. The rest is summarized as "+N more" with a link to your inbox, where nothing is lost.

## Set it up

1. Open **Settings > Personal > Notification settings** (`/settings/notifications`) and choose the **Delivery schedule** tab.
2. Turn on **Quiet hours**.
3. Pick **From** and **Until** (24 hour time) and your **Time zone**. An end earlier than the start means the window crosses midnight, for example 22:00 to 07:00.
4. Leave **Always deliver critical notifications** on unless you want critical ones held too.
5. For each channel choose **Instantly**, **Hourly digest** or **Daily digest**. For a daily digest pick the time it should arrive. For an instant channel you can turn off **Hold during quiet hours** to exempt it.
6. Click **Save schedule**.

Saving releases anything currently held within about a minute, so changing your mind never leaves notifications stuck.

## Time zones

Quiet hours and the daily digest time are evaluated in the time zone you choose, not the server's. Daylight saving changes are handled for you: a 07:00 end stays at 07:00 local time all year.

## What is held, and for how long

A held notification is stored until its release time and delivered by a background job that runs every minute. The job is safe to run on several servers at once, so a digest is never sent twice. If a channel is unreachable the digest is retried with a growing delay and given up on after three attempts. The failure appears in **Settings > Organization > Notification routing > Delivery attempts** for administrators.

If you disable a channel, remove your contact details, or an administrator turns the channel off while notifications are held, the held notifications for that channel are dropped when the digest comes due. They remain in your inbox.

## Ask an assistant to do it

The built-in assistant and any connected MCP client can read and change your schedule. Try "Hold my Slack notifications from 22:00 to 07:00 Berlin time" or "Send my email as a daily digest at 08:30". The assistant reads your current schedule first and changes only what you asked.

## Related

- [Notifications](/checkstack/user-guide/concepts/notifications/)
- [Acknowledge incidents from chat](/checkstack/user-guide/guides/acknowledge-from-chat/)
- [Silence alerts during an incident](/checkstack/user-guide/guides/silence-alerts/)
