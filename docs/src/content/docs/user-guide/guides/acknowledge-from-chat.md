---
title: "Acknowledge incidents from chat"
description: "Add Acknowledge buttons and threaded incident updates to Slack, Discord and Telegram, and link chat accounts to Checkstack users."
---

Incident notifications in Slack, Discord and Telegram can carry an **Acknowledge** button. A click acknowledges the affected systems in Checkstack as the person who clicked, with their own permissions. Incident and maintenance updates also stay in one conversation instead of scattering across the channel.

This page covers what users see, how a chat account is linked, and what an administrator configures for each channel.

## What users see

- **Threads.** The first message about an incident or maintenance starts a conversation. Updates reply to it. When the incident is resolved or the maintenance completes, the original message is marked (a checkmark reaction in Slack, an edit in Discord) and the final update is posted.
- **Acknowledge button.** Click it and the affected systems are acknowledged in Checkstack. You get a reply only you can see, such as "Acknowledged 2 systems in Checkstack."
- **Permissions apply.** The click runs the same acknowledge action as the UI, as you. If you may not acknowledge those systems, you are told so and nothing changes. Team access and system inheritance work exactly as in the app.
- **No buttons on resolution.** The closing message has nothing left to acknowledge.

## Link your chat account (once per channel)

Checkstack must know which Checkstack user a chat account belongs to. A chat platform's user id is never trusted on its own, so you confirm the link while signed in, with a code only your chat account sees:

1. Click **Acknowledge** on an alert that was sent to you. If your chat account is not linked you get a private reply with a link and a 6-digit code.
2. Open the link and sign in as the person the alert was sent to. You land on **Settings > Personal > Notification settings** and a dialog asks for the code.
3. Enter the code, click **Link this account**, then click **Acknowledge** in chat again.

On a **team channel** the alert was not sent to one person, so linking is confirmed on both sides:

1. Click **Acknowledge**. The private reply has a link but no code.
2. Open the link signed in to Checkstack. A dialog shows the chat account; click **Yes, ... is me** only if you clicked the button yourself.
3. Click **Acknowledge** in chat again. The reply now names your Checkstack account and shows a 6-digit code that only your account can enter.
4. Open the link in that reply, enter the code and click **Link this account**.

So a code can never link a chat account to someone else's session: it is bound to the account that claimed it, and the chat account sees whom it is about to act as before it gets a code. Each chat account has its own code limit.

> [!CAUTION]
> Never claim or confirm a link someone else sent you. Whoever controls that chat account would act as you.

The code works for 15 minutes and, for a personal alert, only for the Checkstack account the alert was sent to. After five wrong codes it locks; click the button again for a new one. Linked accounts are listed under **Linked chat accounts** on the same page, where you can disconnect them. A chat account that is already linked to someone else cannot be taken over.

## Administrator setup

Open **Settings > Organization > Notification routing**, choose the channel and fill in the extra fields. All of them are optional: without them the channel still delivers messages, only without buttons.

### Slack

Buttons need a Slack app with interactivity turned on. Threads need the app's bot token.

1. In your Slack app, open **Interactivity & Shortcuts** and turn it on.
2. Set the **Request URL** to `https://<your-checkstack>/api/notification/interactions/notification-slack.slack`.
3. Copy the app's **Signing Secret** (Basic Information) into the Slack channel's **Signing secret** field in Checkstack.
4. For threads, install the app, copy the **Bot User OAuth Token** into **Bot token**, and give the app `chat:write` and `reactions:write`. Each user then enters the **Channel id** to post in next to their webhook URL. Add `channels:read` (and `groups:read` for private channels) so team managers can pick a team channel from a list; the bot then posts to that channel without a webhook.

Checkstack verifies every request with the signing secret and rejects anything older than five minutes or already seen. Without a bot token, incident updates are separate messages (an incoming webhook cannot reply in a thread).

### Discord

Discord only sends button clicks to an application, so the webhook must belong to a Discord application you own.

1. In the Discord developer portal open your application and copy its **Public Key** into the Discord channel's **Public key** field in Checkstack.
2. Set **Interactions Endpoint URL** to `https://<your-checkstack>/api/notification/interactions/notification-discord.discord`. Discord sends a verification request when you save, which Checkstack answers.
3. Create the webhook from that application (an application-owned webhook) so its messages can carry buttons.

For team channels you can also add the application's **Bot token** and your **Server ID**: team managers then pick a channel from the server's list, and the application's bot posts there (its messages carry buttons too). Invite the bot to the server and allow it View Channel and Send Messages.

Plain webhooks cannot reply to a message, so an update is a new message that quotes the original. When the incident is resolved the original is edited to show it. If the original was deleted, a fresh message is posted.

### Telegram

1. Choose a random string and enter it as **Webhook secret** in the Telegram channel in Checkstack.
2. Register the webhook once with the Telegram Bot API:

   ```bash
   curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
     -d "url=https://<your-checkstack>/api/notification/interactions/notification-telegram.telegram" \
     -d "secret_token=<WEBHOOK_SECRET>"
   ```

Telegram includes the secret in a header on every call and Checkstack rejects calls without it. The private reply with the link and the code arrives as a message in your own chat with the bot. If nothing arrives, open the bot, press **Start** and click **Acknowledge** again. Updates reply to the first message and, if that message was deleted, are sent as a new one.

### Microsoft Teams

The bot posts cards to one-to-one chats, which cannot thread. The cards carry no Acknowledge button. Updates arrive as separate messages with an "Update:" or "Resolved:" prefix. Digests and quiet hours work as everywhere else.

> [!IMPORTANT]
> Checkstack must be reachable from the chat platform at the URLs above, and `BASE_URL` must be set so the link in the "link your account" reply is a full address.

## Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| Slack shows "operation_timeout" or an error on click | The request URL is wrong or not reachable from Slack, or the signing secret does not match |
| Button does nothing in Discord | The webhook is not application-owned, or the public key is wrong |
| "This button has expired" | Buttons work for seven days after the message was sent |
| "You are not allowed to do that" | Your Checkstack user lacks the Acknowledge problems permission for those systems |
| "This click was already processed" | The same click was delivered twice; nothing was repeated |

## Related

- [Set quiet hours and digests](/checkstack/user-guide/guides/quiet-hours-and-digests/)
- [Teams and access](/checkstack/user-guide/concepts/teams-and-access/)
- [Notifications](/checkstack/user-guide/concepts/notifications/)
