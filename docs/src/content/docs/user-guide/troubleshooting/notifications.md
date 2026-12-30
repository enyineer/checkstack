---
title: "Notification troubleshooting"
description: "Step-by-step diagnosis for missing or duplicate notifications - delivery logs, follows, integration health, and silencing rules."
---

This page walks you from "I didn't get a notification" to a concrete fix. Notifications in Checkstack pass through several layers (event source -> follow -> strategy -> delivery), and each layer can drop or suppress a message. The order below mirrors that pipeline, so the first answer that says "no" is your problem.

## Step 1: confirm a notification was attempted

The platform records every dispatch attempt on the **Deliveries** page (**Settings > Organization > Notification routing > Deliveries**, `/settings/notification-routing/attempts`). Integration actions run from automations, so their results are on the automation's run (**Automations > Runs**, `/automations/runs`).

What to look for:

| What the log says | What it means | Where to go next |
|-------------------|---------------|------------------|
| No row for the event | The platform never tried to send, for example because nobody follows it or a maintenance window or incident suppressed it. | Step 2 (follows) and step 4 (silencing). |
| Row with status **Success** | The platform sent it successfully. | Check the receiving end (inbox, Slack channel, ...). Use the timestamp and target shown. |
| Row with status **Not needed** | Nothing was sent, because somebody had already taken care of the alert. This is how a phone call that was no longer necessary ends. | Nothing to fix. |
| Row with status **Failure** | The strategy returned an error. | Inspect the **Error** column and go to step 3 (integration health). |

> [!TIP]
> The notifications inbox (the bell, `/notifications`) shows only what was *delivered to you*. The Deliveries page shows what the platform *tried* across all targets - reach for that one when diagnosing missing messages.

## Step 2: check what you follow

You only receive a notification about something you follow, directly or through a parent, and can read.

1. Open the page of the affected thing (the system, incident, health check, ...) and look at its **Follow** button. It shows **Follow**, **Following** or **Muted**; its menu says why, for example when a parent you follow covers it.
2. Open the chevron menu and check that the alert type you expect (Health status, Incidents, ...) is on, and that the minimum importance (**All**, **Warnings and critical**, **Critical**) is not above the alert's importance.
3. Check for a mute. A mute on the thing itself, or on its system or group, blocks the alert even when you follow something else that covers it. **Settings > Personal > Notification settings > Following** (`/settings/notifications/subscriptions`) lists everything you follow or muted.
4. Confirm you can read the thing. You only hear about what you have access to.
5. For external channels, open **Settings > Personal > Notification settings** (`/settings/notifications`) and confirm the channel (email, Slack, ...) is linked and the address is correct.

Following a group covers systems added to it later, so a new system in a followed group needs no extra step.

For the concept overview see [Notifications](/checkstack/user-guide/concepts/notifications/).

## Why did my phone not ring?

A phone rings for **on-call alerts only** until you choose otherwise. A problem you follow reaches your other channels and the bell, but does not call you.

1. Open **Settings > Personal > Notification settings** (`/settings/notifications`) and open **Phone call**.
2. Set **What to send here** to **On-call alerts and everything you follow**.
3. Set **Minimum importance**, and turn on **Also tell me when it is over** if you want to be called when a problem recovers.
4. Press **Save changes**.

If it was an on-call alert that did not ring, the choice above is not the reason: on-call alerts are never left out. Check the **Deliveries** page (step 1) for the call, and that your number is saved and the channel is on.

The same applies to any channel on which you miss messages you follow: check **What to send here**. A message left out this way has no row on the **Deliveries** page.

## Step 3: check integration health

If Deliveries shows **Failed**, the channel could not deliver. Most of the time this is a credential or connectivity problem at the destination.

1. Go to **Settings > Organization > Integrations** (`/settings/integrations`) and open the affected provider (Slack, Teams, webhook, ...).
2. Use the **Test connection** action. If the test fails, the credentials or URL are wrong.
3. Open **Deliveries** (**Settings > Organization > Notification routing**) and read the reason under the name of each failed one. Common patterns:
   - `401 Unauthorized` - token expired or revoked at the destination. Regenerate at the destination, update in Checkstack.
   - `connection refused` / `ETIMEDOUT` - target URL is unreachable from the Checkstack container.
   - `429 Too Many Requests` - the destination is rate-limiting you. Reduce how many alerts you follow or put the channel on a digest.
   - `400 Bad Request` - the destination rejected the payload. Inspect the response body in the log row.

For webhook-style integrations, check that any IP allow-list at the destination includes the Checkstack egress IP.

## Step 4: check silencing

Two distinct mechanisms can silence a notification *deliberately*:

### Active maintenance window

A maintenance window with **Hold back alerts** switched on silences problems that start on the systems it covers while it is in progress, for their whole life (with one "still open" message if they outlast the window).

1. Open **Incidents > Maintenance** (`/maintenance`) and look for a window that overlaps the dispatch time *and* covers the affected system.
2. The window must be in progress. Windows that are scheduled, completed or canceled do not silence.

If you find an unexpectedly active window, you can switch off its **Hold back alerts** toggle to allow alerts again without changing the window dates.

### Active incident

An incident with **Hold back alerts** switched on silences problems that start on its affected systems while it is open. They are listed under **Linked problems** on the incident page, which is the quickest way to confirm an alert was silenced.

1. Open **Incidents** (`/incidents`); the list shows unresolved incidents by default.
2. Look for an incident whose affected systems include the one you expected an alert about.
3. If the incident exists and is silencing, either resolve it or switch off **Hold back alerts** on the incident (`/incidents/<id>`).

For the full silencing contract (which read sites honor it and which don't) see [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

## Why was nobody alerted on-call?

A notification and an on-call alert are different things: only the alert calls and escalates. Open the problem (**Problems**) and check in this order:

1. The page says **On-call is not alerted: this policy only alerts for ...**. The effective policy is narrowed. Change [Which problems alert](/checkstack/user-guide/concepts/on-call/#which-problems-alert), or press **Alert the people on call**.
2. The system page shows no on-call, or a schedule without a policy. Only an [escalation policy](/checkstack/user-guide/concepts/on-call/#escalation-policies) alerts on its own.
3. The problem was muted or silenced by maintenance. The alert opens when the silence ends and the problem is still there.
4. Somebody took the problem over before the alert could open, or an alert for it was already answered. Look at the problem's timeline and at **Incidents > On-call alerts**, with resolved alerts shown.

If an alert did open, its [timeline](/checkstack/user-guide/concepts/on-call/#the-timeline) says who was told on which channel.

## Step 5: verify the underlying event happened

If steps 1-4 all look fine and you still got nothing, sanity-check that the event actually happened.

- Open the affected system's **Checks** tab and the check's run history. Was there a status transition in the expected window? A check that was already unhealthy and stays unhealthy does not fire a new notification.
- For incident-based notifications, check that the incident was actually updated in the window you expected. Each update to an incident you follow sends a notification.

## Step 6: duplicate notifications

If you're getting *too many*, narrow what you follow rather than looking for duplicates: following both a group and a system in it does not send the same alert twice. Open the Follow menu and turn off alert types you do not need, raise the minimum importance to **Warnings+** or **Critical**, or **Mute** a noisy system. **Settings > Personal > Notification settings > Following** lists everything you follow.

Each notification strategy (Slack, Teams, etc.) also de-duplicates within a short window, but cross-target duplicates (one Slack + one email for the same event) are by design - that is what linking two channels does.

## Step 7: links in external channels are broken

If a notification arrives but its links (the action button and the "Affected" system links) point to a broken or blank page in email, Slack, Teams, or another external channel, the cause is almost always `BASE_URL`.

Checkstack builds notification links as relative paths (like `/systems/...`) and fully-qualifies them against `BASE_URL` before sending to external channels, because a relative path has no origin to resolve against outside the app.

1. Confirm `BASE_URL` is set to the exact public URL you type into the browser to reach Checkstack (for example `https://status.example.com`).
2. If it is unset, external links are delivered as relative paths and will not resolve. The notification is still delivered, but with a warning in the backend logs.
3. If it is set to the wrong host (for example an internal cluster address), links resolve to somewhere unreachable. Update it to the public URL and restart.

See [Configuration](/checkstack/user-guide/reference/configuration/) for the full `BASE_URL` description. In-app notifications (the bell) are unaffected because the app resolves relative links itself.

## Where to go next

- [Notifications](/checkstack/user-guide/concepts/notifications/) - the concept overview.
- [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) - the operator-facing silencing walkthrough.
- [Notification delivery](/checkstack/developer-guide/backend/notifications/delivery/) - developer-facing internals of the dispatch pipeline.
