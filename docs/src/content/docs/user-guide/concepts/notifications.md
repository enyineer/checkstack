---
title: Notifications
description: How Checkstack delivers in-app and external alerts, who subscribes to what, and how silencing fits in.
---

Notifications are how Checkstack tells humans that something changed. Every state-change event, incident update, anomaly detection, or maintenance announcement runs through the same fan-out mechanism: identify the event, find the people subscribed to it, and deliver the message in-app and through whichever external channels they have configured. This page explains the model.

## Two delivery surfaces

Checkstack delivers every notification in up to two places:

1. **In-app.** A bell icon in the top bar shows unread notifications. Each notification has a title, a body (supports Markdown), an importance level (`info`, `warning`, `critical`), an optional primary action button, and a list of "subjects" (chips that link back to the affected entities).
2. **External strategies.** If the recipient has configured an external delivery channel (Slack DM, Discord, email, Telegram, Pushover, ...), the notification is also shipped there. Each external delivery is logged so admins can see whether it succeeded.

In-app is always on. External delivery is opt-in per user, per strategy.

> [!NOTE]
> Most notifications collapse into a single in-app card when they share a "collapse key". For example, multiple health-state transitions for the same system (degraded -> unhealthy -> healthy) appear as one card you can expand, instead of three separate entries.

> [!NOTE]
> When a health check fans out across environments, a change in one environment sends one notification scoped to that environment ("... is unhealthy in environment X"). The overall system rollup describes the same outage, so it is not sent as a second, duplicate notification - you get one notification per affected environment, not one per environment plus a system-wide one. Systems without environments still get the single system-level notification. See [Monitor a service across staging and production](/checkstack/user-guide/guides/monitor-across-environments/).

## Who gets what: subscriptions

The model is "subscribe by target". A **target** is a resource of a known kind (a system, a group, "globally"). A **subscription** says "this user wants to be notified about events of this kind for this target".

Examples:

- "Notify me about anomalies on the **payments-api** system."
- "Notify me about incidents touching any system in the **Payments team** group."
- "Notify me when **any** health check goes unhealthy" (a global subscription).

Subscriptions inherit through resource hierarchies where they exist:

- A system that belongs to a group inherits the group's subscriptions. If you subscribe to the "Payments team" group, you receive notifications for every system in it without subscribing system-by-system.
- New systems added to that group automatically inherit the subscription. No backfill step required.
- When you open the bell on a system that is already covered by one of its groups, each notification type shows an "Inherited from: `<group>`" hint. You can still "Override here" to add a granular, system-only subscription for that type on top of the inherited group coverage.

> [!IMPORTANT]
> Subscriptions belong to **users**, not to roles or teams. Each user controls their own subscription list under their notification settings.

## Notification targets

Every event in the platform carries a target type (`catalog.system`, `catalog.group`, `<plugin>.<resource>`). The targets you typically see in the UI are:

- **Systems**, owned by the catalog plugin.
- **Groups**, owned by the catalog plugin.
- **Global** subscriptions, for events that do not belong to any specific resource (rare, mostly used by platform-level signals).

Other plugins can register their own target types, but the catalog-driven ones cover the day-to-day flows.

## What kinds of notifications you can receive

The bundled plugins emit these notification families:

| Family | Source | Example |
|--------|--------|---------|
| Health-state change | `healthcheck-backend` | "Payment API went unhealthy on HTTP-200 check." |
| Anomaly detected | `anomaly-backend` | "Latency on Payment API drifted above expected range." |
| Incident lifecycle | `incident-backend` | "Incident opened: Payment API outage. Status: investigating." |
| Maintenance lifecycle | `maintenance-backend` | "Scheduled maintenance starting in 15 minutes." |
| Dependency cascade | `dependency-backend` | "Checkout API impacted because Payment DB is unhealthy." |
| Satellite connectivity | `satellite-backend` | "Satellite offline: eu-west-1 probe." |
| SLO digest | `slo-backend` | "Weekly SLO digest: 1 breaching." Subscribe on the SLOs page. |

Each family registers its own subscription specs, so you can subscribe granularly: "incidents only", "anomalies only", "all of the above".

## External strategies

External strategies are notification plugins that deliver the message outside Checkstack. The bundled ones include:

- Slack (DM to a Slack user, or post to a channel).
- Microsoft Teams.
- Discord.
- Email (SMTP).
- Telegram.
- Webex.
- Pushover.
- Gotify.
- Backstage.

Each channel uses its native format, so a notification looks right wherever it lands:

| Channel | What you see |
|---------|--------------|
| Slack | A card with a header, the message, key facts, the affected systems, a timestamp and an **Open** button |
| Discord | An embed coloured by severity, the title linking to Checkstack, facts, affected systems and a footer |
| Microsoft Teams | An Adaptive Card with a severity-coloured header, facts, affected systems and a button |
| Telegram | A formatted message with a bold title, severity icon, affected systems and a link button |
| Email | The branded HTML email with facts, affected systems, a button, and a full plain-text version |
| Pushover, Gotify, Webex, Backstage | The same content as formatted or plain text, with the link attached |

Messages never ping @everyone or @channel from user-written text, and links are limited to
web addresses. Very long messages are shortened to fit each service's limit, keeping the
title, facts and link.

Admins turn channels on under **Settings > Organization > Notification routing > Delivery channels** (`/settings/notification-routing`). Each user then links the channels they want to receive on under **Settings > Personal > Notifications**. Authentication details (Slack OAuth tokens, SMTP passwords, ...) are encrypted at rest. See [Secret encryption](/checkstack/user-guide/reference/secret-encryption/).

External delivery is per-attempt. Each `send()` call writes a row to a delivery attempt log with success/failure status, duration, and an error message if the send failed. Admins can audit failures from the UI to spot a misconfigured webhook or a dead channel.

> [!TIP]
> External strategies do not retry on failure today. A failure is a final, surfaced outcome. If a Slack channel disappears or an SMTP server is unreachable, the attempt logs the failure and moves on. Admins should periodically check the delivery log for repeat failures.

## Quiet hours, digests and chat buttons

You can hold notifications on your external channels during quiet hours and receive them as one digest when the window ends, or put a channel on an hourly or daily digest. Critical notifications bypass both by default. See [Set quiet hours and digests](/checkstack/user-guide/guides/quiet-hours-and-digests/).

Incident and maintenance updates stay in one thread on Slack and Telegram (and reference the original on Discord), and incident messages can carry an **Acknowledge** button that acts as the clicking user after a one-time account link. See [Acknowledge incidents from chat](/checkstack/user-guide/guides/acknowledge-from-chat/).

## Silencing

Notifications honour two suppression sources for the systems they affect:

- An **active incident** with `suppressNotifications: true` attached to the system.
- An **in-progress maintenance** with `suppressNotifications: true` attached to the system.

When either match, the platform skips the notification. The relevant dispatch sites are the health-check executor (state transitions) and the dependency notification path (cascades). Suppression does not silence the incident or maintenance's own lifecycle events; those are the whole point of having them.

For the full contract see [Alert silencing](/checkstack/developer-guide/architecture/alert-silencing/). The how-to is [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

> [!NOTE]
> Suppression is best-effort. If the silencing lookup itself errors (a network blip in a distributed setup), the platform fails open and delivers the notification anyway. Better to deliver a redundant alert than swallow a real one.

## How a notification flows

Roughly, end to end:

```text
[event source] -- emits hook --> [notification-backend]
                                       |
                                       v
                       resolve target -> resource
                                       |
                                       v
                       walk parent edges (group -> system)
                                       |
                                       v
              query subscribers for matching subscriptions
                                       |
                                       v
                 +-----------------+   +--------------------+
                 | write in-app row|   | for each external  |
                 |  (notifications)|   | strategy on user   |
                 +-----------------+   |   strategy.send()  |
                                       +--------------------+
                                                  |
                                                  v
                                       log delivery attempt
```

Silencing checks happen before subscriber resolution; if a system is silenced, the executor that fired the event skips notification dispatch entirely.

## UI tour

| Where to go | What you do there |
|-------------|-------------------|
| **Bell icon** (top bar) | Read in-app notifications, dismiss, jump to subjects. Updates about the same thing are grouped into one thread with a `+N updates` toggle; the count shows the unread number. |
| **Settings > Personal > Notifications** (`/settings/notifications`) | Link your delivery channels (Slack, email, ...) and manage what you are subscribed to. |
| **Settings > Personal > Notifications > Subscriptions** (`/settings/notifications/subscriptions`) | Subscribe to systems, groups, and event families. |
| **Systems page, Grouped view > bell** | Subscribe directly from the Systems page (`/systems?view=grouped`): a bell on each group header covers every system in the group, and a bell on each system row subscribes to that one system (showing when it is already inherited from a group). |
| **System page > Settings tab > Notifications** | Subscribe to all notification families for one system in one click. |
| **Settings > Organization > Notification routing > Delivery channels** (`/settings/notification-routing`) | Admin setup of which external channels are available, plus the **Retention** section. |
| **Settings > Organization > Notification routing > Delivery attempts** (`/settings/notification-routing/attempts`) | Admin view of every external delivery attempt. |

## Where to go next

- **Hands-on.** Walk through [Wire up Slack notifications](/checkstack/user-guide/guides/wire-up-slack/) for a typical external-strategy setup.
- **Silencing.** Read [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).
- **Webhooks to other tools.** [Integrations](/checkstack/user-guide/concepts/integrations/) is the outbound side for things like Jira, distinct from per-user external notifications.
