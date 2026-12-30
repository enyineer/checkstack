---
title: Notifications
description: How Checkstack delivers in-app and external alerts, how following decides who hears about what, and how silencing fits in.
---

Notifications are how Checkstack tells humans that something changed. Every state-change event, incident update, anomaly detection, or maintenance announcement runs through the same fan-out mechanism: identify the event, find the people who follow it, and deliver the message in-app and through whichever external channels they have configured. This page explains the model.

## Two delivery surfaces

Checkstack delivers every notification in up to two places:

1. **In-app.** A bell icon in the top bar shows unread notifications. Each notification has a title, a body (supports Markdown), an importance level (`info`, `warning`, `critical`), an optional primary action button, and a list of "subjects" (chips that link back to the affected entities).
2. **External strategies.** If the recipient has configured an external delivery channel (Slack DM, Discord, email, Telegram, Pushover, ...), the notification is also shipped there. Each external delivery is logged so admins can see whether it succeeded.

In-app is always on. External delivery is opt-in per user, per strategy.

> [!NOTE]
> Most notifications collapse into a single in-app card when they share a "collapse key". For example, multiple health-state transitions for the same system (degraded -> unhealthy -> healthy) appear as one card you can expand, instead of three separate entries.

> [!NOTE]
> When a health check fans out across environments, a change in one environment sends one notification scoped to that environment ("... is down in environment X"). The overall system rollup describes the same outage, so it is not sent as a second, duplicate notification - you get one notification per affected environment, not one per environment plus a system-wide one. Systems without environments still get the single system-level notification. See [Monitor a service across staging and production](/checkstack/user-guide/guides/monitor-across-environments/).

## Who gets what: following

You decide what you hear about by **following** things. There is one **Follow** button wherever something is shown. You can follow:

- A **system** or a **group** of systems.
- An **incident**, a **maintenance** window or a **health check**.
- A **satellite**.
- The **SLO digest**.
- **Everything** for one alert type, with the "Follow incidents", "Follow maintenance windows", "Follow health checks", "Follow anomalies", "Follow dependencies" and "Follow satellites" buttons on the list pages.

### The Follow button

- **One click** follows all alerts about that thing.
- The **chevron menu** next to it lets you:
  - Pick the alert types you want: Incidents, Maintenance, Health status, Anomaly detection, Dependency impact, Satellite connectivity, SLO digest. The menu only lists the types that apply to what you are looking at.
  - Set a minimum importance: **All**, **Warnings and critical** or **Critical**.
  - **Mute** it, so you stop hearing about it.
  - **Unfollow** it.
  - Open **All my notification settings**.
- On a list page the menu is only about that list: "All incidents" changes nothing else you follow.

After you click **Follow**, the menu opens so you can narrow it right away. If you have not connected an external channel yet, the menu says the alerts only reach the bell and links to **Settings > Personal > Notification settings** to connect one.

Guests do not see the button.

### Inheritance and mute

- Following a **group** covers every system in it, including systems added later.
- Following a **system** covers its incidents, maintenance windows and health checks.
- When something is already covered by a parent you follow, its button shows **Following** and its menu says why, for example "You follow Production, so this one is included."
- A **mute** on one thing blocks you from hearing about it through anything you follow. Follow a group for incidents and mute one noisy system in it, and you hear about every other system in the group.
- You only hear about things you can read. You cannot follow something you cannot see.

### Environments

On a system or group page the Follow menu has an **Environments** part. **All** (the default) notifies you about every environment. **Only some** lets you tick the environments you want, for example only Production. **Also problems not tied to an environment** (on by default) keeps notifications that belong to no environment, such as a system-wide incident.

Picking environments narrows only that one follow. It does not stop other environments that reach you through something broader you follow, such as **Everything**. The menu says so, for example "Staging still reaches you through: Everything". To stop an environment everywhere, mute it.

> [!IMPORTANT]
> Follows belong to **users**, not to roles or teams. Each user controls their own list under **Settings > Personal > Notification settings > Following**.

### Where the Follow buttons are

| Page | Where |
|------|-------|
| **Systems** | Grouped view: each group header and each system row. Table view: each system row, and each group chip in the Groups column. |
| **System page** | The page header. |
| **Manage > Groups** | Each group row. |
| **Incidents** | The list header ("Follow incidents"), each row, and the incident page header. |
| **Maintenance** | The list header ("Follow maintenance windows"), each row, and the maintenance page header. |
| **Health checks** | The list header ("Follow health checks"), each row, the health check editor header, and the history page of a check on a system. |
| **Anomalies** | The page header ("Follow anomalies"). |
| **Dependency map** | The page header ("Follow dependencies"). |
| **SLOs** | The page header (the SLO digest). |
| **Satellites** | The page header ("Follow satellites"), each row, and the edit dialog. |

### Everything you follow

**Settings > Personal > Notification settings > Following** (`/settings/notifications/subscriptions`) lists everything you follow or muted, grouped by kind. Each row names the alerts you get (or the ones you muted), links to the item itself, and has the same bell as everywhere else, so you can change alert types, importance, mute or unfollow without leaving the page. A **Follow everything** control at the top follows every alert of the types you pick, wherever it happens.

> [!NOTE]
> Before 1.0 this section was called **Subscriptions** and you subscribed per plugin to a system or group. When you upgrade, every existing subscription becomes a follow automatically. Nobody gains or loses a notification.

## What kinds of notifications you can receive

The bundled plugins send these alert types:

| Alert type | Source | Example |
|--------|--------|---------|
| Health status | `healthcheck-backend` | "Payment API went unhealthy on HTTP-200 check." |
| Anomaly detection | `anomaly-backend` | "Latency on Payment API drifted above expected range." |
| Incidents | `incident-backend` | "Incident opened: Payment API outage. Status: investigating." |
| Maintenance | `maintenance-backend` | "Scheduled maintenance starting in 15 minutes." |
| Dependency impact | `dependency-backend` | "Checkout API impacted because Payment DB is unhealthy." |
| Satellite connectivity | `satellite-backend` | "Satellite offline: eu-west-1 probe." |
| SLO digest | `slo-backend` | "Weekly SLO digest: 1 missed." Follow it on the SLOs page. |

Pick the ones you want in the Follow menu: "incidents only", "anomalies only", or all of them.

## Delivery channels

External strategies are notification plugins that deliver the message outside Checkstack. The bundled ones include:

- Slack (DM to a Slack user, or post to a channel).
- Microsoft Teams (a bot messages you, so the Checkstack app must be installed for you in Teams).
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
| Discord | An embed colored by severity, the title linking to Checkstack, facts, affected systems and a footer |
| Microsoft Teams | An Adaptive Card with a severity-colored header, facts, affected systems and a button |
| Telegram | A formatted message with a bold title, severity icon, affected systems and a link button |
| Email | The branded HTML email with facts, affected systems, a button, and a full plain-text version |
| Pushover, Gotify, Webex, Backstage | The same content as formatted or plain text, with the link attached |

Messages never ping @everyone or @channel from user-written text, and links are limited to
web addresses. Very long messages are shortened to fit each service's limit, keeping the
title, facts and link.

Admins set channels up under **Settings > Organization > Notification routing > Delivery channels** (`/settings/notification-routing`). The page is a compact list: one row per installed channel with its name, a one-line description, a status and a **Set up** link (or **Edit** once set up). The status is **Not set up** while a needed setting is missing, **Off**, **Working** when its last deliveries arrived, **Not working** with the reason when they all failed, or **On, not used lately** when nothing was sent in the last 7 days. Each channel opens on its own page (`/settings/notification-routing/channel/<channel id>`) with:

- **Before you start**: the channel's own setup guide, when it has one (for example how to create the Slack app).
- The channel's **settings**, grouped into sections. Secrets are stored encrypted and never shown again; leave a stored secret blank to keep it. When you change the address it is sent to, enter it again.
- **Test**: press **Run test** to send yourself a test message through the channel with the settings on the page, before you save. The test goes to your own address on that channel, so add yours under **Settings > Personal > Notification settings** first. If it fails, the result shows the reason, with technical details you can expand.
- **Status**: the **Use this channel** switch. While it is off, the channel keeps its settings but delivers nothing, and people can only connect it while it is on.

Press **Save** to apply all of it at once; leaving with unsaved changes asks first. When no channel is turned on, the personal Notifications page links admins to Notification routing and tells everyone else who to ask. Each user then links the channels they want to receive on under **Settings > Personal > Notification settings**. Authentication details (Slack OAuth tokens, SMTP passwords, ...) are encrypted at rest. See [Secret encryption](/checkstack/user-guide/reference/secret-encryption/).

Some channels reach you at your own address in another system, for example your Backstage user. Checkstack never guesses that address: you connect it once, by signing in to that system, by confirming a suggestion with a 6-digit code sent there, or by typing it and confirming the code. Until then nothing is sent to that channel. Channels that use your account email show **Email not verified** when your email is not proven yet; sign in once with your company login, or ask an admin. See [Send alerts to Backstage](/checkstack/user-guide/guides/send-alerts-to-backstage/).

External delivery is per-attempt. Each `send()` call writes a row to a delivery attempt log with success/failure status, duration, and an error message if the send failed. Admins can audit failures from the UI to spot a misconfigured webhook or a dead channel.

> [!TIP]
> When a channel is briefly unavailable or asks to slow down, the message is sent again after 15 seconds, one minute and five minutes. Each try is a row in the log. A failure that another try cannot fix (a wrong token, a deleted channel) is not repeated, so check the log for channels that keep failing.

## What each channel receives

You choose per channel how much of it reaches you. Open **Settings > Personal > Notification settings** (`/settings/notifications`), open the channel and set **What to send here**:

- **On-call alerts only**: you are reached on this channel when you are on call and nothing else.
- **On-call alerts and everything you follow**: also the messages about what you follow. Set **Minimum importance** (**All**, **Warnings and critical**, **Critical**) and whether to **Also tell me when it is over** (a problem recovered, an incident was resolved, a maintenance finished).

Every channel starts with everything, except phone calls: a phone rings for on-call alerts only until you widen it. The closed channel card says so, for example "On-call alerts only".

Whatever you choose, these always arrive: on-call alerts, test messages and account messages such as a password reset. The bell shows everything.

A few details:

- "It is over" is judged by the importance of what ended. With **Critical**, you hear that a critical problem recovered, but not that a warning did. A flapping problem is not over.
- A message that stands for several changes counts as over only when all of them are.
- A message that is left out is not sent later, and is not collected into a digest. On Slack, Discord or Telegram the earlier message of the thread stays as it was.
- This is separate from the Follow button: following decides which things you hear about, this decides which channel tells you.

## Quiet hours, digests and chat buttons

You can hold notifications on your external channels during quiet hours and receive them as one digest when the window ends, or put a channel on an hourly or daily digest. Critical notifications bypass both by default. See [Set quiet hours and digests](/checkstack/user-guide/guides/quiet-hours-and-digests/).

Incident and maintenance updates stay in one thread on Slack and Telegram (and reference the original on Discord), and incident messages can carry an **Acknowledge** button that acts as the clicking user after a one-time account link. See [Acknowledge incidents from chat](/checkstack/user-guide/guides/acknowledge-from-chat/).

## Team channels

A team manager can give a team shared channels (a Slack, Discord or Telegram channel, a webhook or a shared mailbox) and let the team follow systems, groups and incidents. A team channel receives only alerts about what the team can read, on its own schedule (instant, hourly or daily digest, quiet hours), with an Acknowledge button where the channel supports one. See [Send a team's alerts to a shared channel](/checkstack/user-guide/guides/team-channels/).

## Silencing

Two suppression sources silence the [problems](/checkstack/user-guide/concepts/problems/) of the systems they affect:

- An **active incident** with `suppressNotifications: true` attached to the system.
- An **in-progress maintenance** with `suppressNotifications: true` attached to the system.

A problem that starts while either covers its system is silent for its whole life; if it is still open when the silence ends you get one "still open" message. A problem announced before the silence still sends its "recovered" message. Dependency cascades from a silenced system are skipped too. Suppression does not silence the incident or maintenance's own lifecycle events; those are the whole point of having them.

For the full contract see [Alert silencing](/checkstack/developer-guide/architecture/alert-silencing/). The how-to is [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

> [!NOTE]
> A silenced problem is checked again whenever the incident or maintenance changes and once a minute, so a missed change still ends in one "still open" message.

## How a notification flows

Roughly, end to end:

```text
[event source] -- emits hook --> [notification-backend]
                                       |
                                       v
                       resolve target -> resource
                                       |
                                       v
          walk parents (incident -> system -> group -> everything)
                                       |
                                       v
         find followers (a mute on the way blocks; read access required)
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

Silencing is decided when a problem opens, before followers are resolved: a silenced problem sends nothing until its silence ends.

## UI tour

| Where to go | What you do there |
|-------------|-------------------|
| **Bell icon** (top bar) | Read in-app notifications, dismiss, jump to subjects. Updates about the same thing are grouped into one thread with a `+N updates` toggle; the count shows the unread number. |
| **Settings > Personal > Notification settings** (`/settings/notifications`) | Link your delivery channels (Slack, email, ...). |
| **Settings > Personal > Notification settings > Following** (`/settings/notifications/subscriptions`) | See everything you follow or muted, unfollow or unmute, and follow everything for some alert types. |
| **Follow button** (systems, groups, incidents, maintenance, health checks, satellites, list pages) | Follow or mute what you are looking at. See [Where the Follow buttons are](#where-the-follow-buttons-are). |
| **Settings > Organization > Notification routing > Delivery channels** (`/settings/notification-routing`) | Admin list of the external channels (open one to set it up, test it and turn it on), plus the **Retention** section. |
| **Settings > Organization > Notification routing > Deliveries** (`/settings/notification-routing/attempts`) | Admin view of every external delivery attempt. |

## Where to go next

- **Hands-on.** Walk through [Wire up Slack notifications](/checkstack/user-guide/guides/wire-up-slack/) for a typical external-strategy setup.
- **Silencing.** Read [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).
- **Webhooks to other tools.** [Integrations](/checkstack/user-guide/concepts/integrations/) is the outbound side for things like Jira, distinct from per-user external notifications.
