---
title: "Wire up Slack notifications"
description: "Install the Slack notification plugin, create a Slack incoming webhook, follow a system, and confirm delivery."
---

This walkthrough connects Checkstack to a Slack workspace so users receive notifications when system health changes or an incident is updated. Slack delivery uses incoming webhooks, so every user provides their own webhook URL; there is no admin-level Slack credential to manage.

## 1. Install the Slack plugin

If your instance does not already have the Slack notification plugin installed, follow [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/) to add `@checkstack/notification-slack-backend` from npm.

Once installed, the **Slack** strategy appears in the notification settings.

## 2. Create a Slack incoming webhook

In Slack, mint an incoming webhook for the channel that should receive notifications:

1. Open [Slack API Apps](https://api.slack.com/apps) and create a new app (or pick an existing one).
2. Under **Features**, click **Incoming Webhooks** and toggle the feature **On**.
3. Click **Add New Webhook to Workspace**.
4. Select the channel that should receive notifications. You can also point the webhook at a private channel or your own DM channel for personal notifications.
5. Copy the **Webhook URL**. It looks like `https://hooks.slack.com/services/T.../B.../...`.

> [!IMPORTANT]
> Treat the webhook URL as a secret. Anyone with the URL can post to the channel as the app.

## 3. Register the webhook in Checkstack

Each user configures their own webhook from their notification settings:

1. Open the account menu (your avatar at the right of the top bar), click **Settings** and choose **Notifications** under **Personal** (`/settings/notifications`).
2. On the **Your channels** tab, find the **Slack** card (it shows a **Setup required** badge until your webhook is saved) and expand it with the chevron button at its right.
3. Paste the webhook URL into the **Webhook URL** field.
4. Click **Save changes**.

Checkstack validates that the URL is well-formed and stores it encrypted at rest. It is not shown again: the field stays blank when you come back, and a blank field keeps the stored URL.

## 4. Follow a system

Slack is a delivery channel, not a follow: once your webhook is saved, every notification about something you follow can reach it. A channel stays quiet until you follow something:

1. Open the system you want notifications for from **Systems**.
2. Click **Follow** in the page header to follow every alert type for the system.
3. To pick only some, click the chevron next to the button and choose the alert types that apply to a system: **Health status**, **Incidents**, **Maintenance**, **Anomaly detection** and **Dependency impact**, plus any a plugin adds. You can also set a minimum importance (**Everything**, **Warnings+** or **Critical**).

Follows save as you click; there is no separate save step. There is no channel choice in the menu: Slack and your other configured channels receive every notification you follow.

> [!TIP]
> Follow a group instead of a system (from the group header on the **Systems** page) to hear about every system in it, including ones added later. To silence one noisy system in a followed group, open its Follow menu and click **Mute**.

## 5. Test delivery

Send a test message to verify the wiring before you rely on it:

1. Open **Settings > Personal > Notification settings** (`/settings/notifications`) and go to **Your channels**.
2. On the **Slack** card, click the **Send test notification** button (the paper-plane icon). It is only shown once the webhook is configured.
3. Within a second or two, the Slack channel receives the test message. If delivery fails, the card shows the full error so you can copy it.

If nothing arrives:

- Re-open **Settings > Personal > Notification settings**, expand the **Slack** card, paste the webhook URL again and save.
- Ask an admin to open **Settings > Organization > Notification routing > Deliveries** (`/settings/notification-routing/attempts`) and look for a row matching the test attempt. The log records every dispatch, including failures with the response body Slack returned.
- Confirm the Slack app is still installed in your workspace and the webhook has not been revoked.

## 6. Tune the noise level

Once delivery works, prune false-positive noise:

- Adjust the system's state thresholds so it does not flip on a single failed run.
- Follow only the alert types you need (for example Incidents but not Health status), or raise the minimum importance in the Follow menu. The Slack message color and emoji are driven by importance (`info`, `warning`, `critical`).
- During known disruptions, turn on **Hold back alerts** on the incident or maintenance window. See [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

## See also

- [Notifications](/checkstack/user-guide/concepts/notifications/) - the underlying delivery model.
- [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/) - how to add the Slack plugin if it is not installed yet.
- [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) - suppress notifications during incidents and maintenances.
