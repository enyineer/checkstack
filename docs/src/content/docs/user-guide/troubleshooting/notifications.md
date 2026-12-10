---
title: "Notification troubleshooting"
description: "Step-by-step diagnosis for missing or duplicate notifications - delivery logs, subscriptions, integration health, and silencing rules."
---

This page walks you from "I didn't get a notification" to a concrete fix. Notifications in Checkstack pass through several layers (event source -> subscription -> strategy -> delivery), and each layer can drop or suppress a message. The order below mirrors that pipeline, so the first answer that says "no" is your problem.

## Step 1: confirm a notification was attempted

The platform records every dispatch attempt on the **Delivery attempts** page (**Settings > Organization > Notification routing > Delivery attempts**, `/settings/notification-routing/attempts`). Integration actions run from automations, so their results are on the automation's run (**Automations > Runs**, `/automations/runs`).

What to look for:

| What the log says | What it means | Where to go next |
|-------------------|---------------|------------------|
| No row for the event | The platform never tried to send, for example because nobody is subscribed or a maintenance window or incident suppressed it. | Step 2 (subscriptions) and step 4 (silencing). |
| Row with status **Success** | The platform sent it successfully. | Check the receiving end (inbox, Slack channel, ...). Use the timestamp and target shown. |
| Row with status **Failure** | The strategy returned an error. | Inspect the **Error** column and go to step 3 (integration health). |

> [!TIP]
> The notifications inbox (the bell, `/notifications`) shows only what was *delivered to you*. The Delivery attempts page shows what the platform *tried* across all targets - reach for that one when diagnosing missing messages.

## Step 2: check subscriptions

A user only receives a notification if they (or their team) are subscribed to the event source.

1. Open **Settings > Personal > Notifications** (`/settings/notifications`, or **Notification preferences** in the account menu).
2. Confirm the target type you expect (email, Slack, ...) is enabled and the address/channel is correct.
3. Confirm a subscription exists for the source: a system, system group, or an event type that covers the failing check.

A common gotcha: subscriptions to a *group* don't backfill when a new system is added to the group; check that the affected system is actually covered by the subscription you expect.

For the concept overview see [Notifications](/checkstack/user-guide/concepts/notifications/).

## Step 3: check integration health

If Delivery attempts shows **Failure**, the target strategy could not deliver. Most of the time this is a credential or connectivity problem at the destination.

1. Go to **Settings > Organization > Integrations** (`/settings/integrations`) and open the affected provider (Slack, Teams, webhook, ...).
2. Use the **Test connection** action. If the test fails, the credentials or URL are wrong.
3. Open **Delivery attempts** (**Settings > Organization > Notification routing**) and read the **Error** column for the failing rows. Common patterns:
   - `401 Unauthorized` - token expired or revoked at the destination. Regenerate at the destination, update in Checkstack.
   - `connection refused` / `ETIMEDOUT` - target URL is unreachable from the Checkstack container.
   - `429 Too Many Requests` - the destination is rate-limiting you. Reduce subscription cadence or batch.
   - `400 Bad Request` - the destination rejected the payload. Inspect the response body in the log row.

For webhook-style integrations, check that any IP allow-list at the destination includes the Checkstack egress IP.

## Step 4: check silencing

Two distinct mechanisms can silence a notification *deliberately*:

### Active maintenance window

A maintenance window with **Suppress notifications** switched on silences notifications for every system it covers, for as long as it is active.

1. Open **Incidents > Maintenance** (`/maintenance`) and look for a window that overlaps the dispatch time *and* covers the affected system.
2. The window must be in progress. Windows that are scheduled, completed or cancelled do not silence.

If you find an unexpectedly active window, you can switch off its **Suppress notifications** toggle to allow alerts again without changing the window dates.

### Active incident

An incident with **Suppress notifications** switched on silences downstream alerts for its affected systems while it is open.

1. Open **Incidents** (`/incidents`); the list shows unresolved incidents by default.
2. Look for an incident whose affected systems include the one you expected an alert about.
3. If the incident exists and is silencing, either resolve it or switch off **Suppress notifications** on the incident (`/incidents/<id>`).

For the full silencing contract (which read sites honour it and which don't) see [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

## Step 5: verify the underlying event happened

If steps 1-4 all look fine and you still got nothing, sanity-check that the event actually happened.

- Open the affected system's **Checks** tab and the check's run history. Was there a status transition in the expected window? A check that was already unhealthy and stays unhealthy does not fire a new notification.
- For incident-based notifications, check that the incident transitioned to a status that triggers your subscription (some subscriptions only fire on creation, not on every update).

## Step 6: duplicate notifications

If you're getting *too many*, the most common cause is overlapping subscriptions - the same user is subscribed at both the system and the system-group level, and each subscription dispatches independently. Open **Settings > Personal > Notifications** (the **Subscriptions** section) and prune.

Each notification strategy (Slack, Teams, etc.) also de-duplicates within a short window, but cross-target duplicates (one Slack + one email for the same event) are by design - that is what subscribing to two targets does.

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
