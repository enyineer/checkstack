---
title: "Silence alerts during an incident"
description: "Suppress notification noise for a system using incident suppression, scheduled maintenance, or a personal mute, and understand what each option covers."
---

When something is broken, the last thing on-call needs is twenty pages of duplicate alerts. Checkstack offers a small, intentional set of silencing tools. This guide walks through the three ways to silence, when to reach for each, and exactly what they suppress versus leave running. For the engineering contract behind silencing, see [Alert silencing (developer)](/checkstack/developer-guide/architecture/alert-silencing/).

## The shape of silencing in Checkstack

Alerts about things going wrong are [problems](/checkstack/user-guide/concepts/problems/). An incident or maintenance window with **Hold back alerts** silences the problems of its systems, one problem at a time, by one rule: **you hear the end of what you heard the start of.**

| What happens | What you get |
|--------------|--------------|
| A problem starts while the system is silenced, and is over before the silence ends | Nothing, ever. |
| A problem starts while silenced, flaps for hours, and is still going when the silence ends | One "still open" message. Its recovery is announced later as usual. |
| A problem was announced before the silence, gets worse and recovers during it | The "got worse" message is skipped; the "recovered" message is sent. |
| A problem gets worse during the silence and is still that bad when it ends | The "got worse" message, when the silence ends. |
| Two silencing records cover the system | Silent until the last one ends. |

So you are never left with an "opened" that never recovers, and a check flapping during an incident no longer wakes anyone.

There are three options for silencing today:

1. **Incident with **Hold back alerts**** - silence reactively, when something is already broken.
2. **Maintenance window with **Hold back alerts**** - silence proactively, for a planned, scheduled disruption.
3. **Personal mute** - stop hearing about one thing yourself, without affecting anyone else.

## 1. Send no notifications for an incident

Use this when something is broken right now and you want to stop the noise immediately.

1. Open the **Incidents** page and click **Report incident** (or open the existing incident if one is already open and click **Edit**).
2. In the editor, pick the **Affected systems** that should fall silent.
3. In the **Notifications** section, turn on **Hold back alerts**.
4. Click **Report incident** (or **Save changes**).

The suppression is active as long as the incident is active - any status that is NOT `resolved` qualifies (`investigating`, `identified`, `fixing`, `monitoring`). Resolving the incident, switching suppression off or removing a system ends the silence for those systems: problems still open get one "still open" message.

What is silenced:

- Problems on the affected systems that START while the incident is active (failing health checks and other problem kinds), for their whole life.
- Dependency-cascade notifications - if an upstream system you marked is silenced, downstream alerts that would cascade from it are also skipped.

Every problem the incident silences is linked to it: the incident page lists it under **Linked problems**, and its recovery shows on the incident timeline as an internal update.

What is NOT silenced:

- The incident's own update timeline. Status updates and notes you post are intentionally always sent. Followers see your progress.
- Notifications about resources that are not attached to the incident.

The full operator walkthrough is [Open and resolve an incident](/checkstack/user-guide/guides/open-and-resolve-incident/).

## 2. Silence with a scheduled maintenance

Use this when you know a disruption is coming and want to pre-arm the silencing.

1. Open the **Maintenance** page and click **Schedule maintenance**.
2. Give it a title, set the start and duration, and pick the affected systems.
3. Turn on **Hold back alerts** in the **Notifications** section.
4. Click **Schedule maintenance** in the save bar.

> [!NOTE]
> Suppression on a maintenance kicks in only when the maintenance transitions to `in_progress`. A `scheduled` maintenance (waiting to start) or a `completed` one (already ended) does not silence anything. Checkstack auto-transitions at the start and end times.

What is silenced: same as incident suppression - problems on the affected systems that start while the window is `in_progress`, and dependency-cascade notifications. A problem still open when the window completes or is closed sends one "still open" message.

What is NOT silenced: the maintenance's own update timeline, and resources not attached to the window.

The full operator walkthrough is [Schedule a maintenance window](/checkstack/user-guide/guides/schedule-maintenance/).

## 3. Mute or narrow what you follow

The two flags above silence at the system level, for everyone who follows it. If only you are getting too much:

1. Open the page of the noisy thing (a system, a health check, an incident, ...) and click the chevron next to its **Follow** button.
2. Pick one:
   - **Mute** stops you hearing about it at all, even through a group or "everything" you follow. You keep hearing about everything else you follow.
   - Turn off alert types you do not need, or raise the minimum importance to **Warnings and critical** or **Critical**.
   - **Unfollow** removes a follow you set on this thing. If the menu says "You follow `<name>`, so this one is included.", the follow is on a parent: mute here, or change the follow on the parent.

**Settings > Personal > Notification settings > Following** (`/settings/notifications/subscriptions`) lists everything you follow or muted, with **Unfollow** and **Unmute** on each row.

This is per-user; it does not affect anyone else's deliveries on the same system.

## Which option to use

| Situation | Use |
|-----------|-----|
| Something is broken right now and we are reporting it. | Incident with **Hold back alerts**. |
| Planned maintenance is scheduled. | Maintenance window with **Hold back alerts**. |
| Something I follow is firing for a non-issue. | Mute it, or narrow the alert types and importance in its Follow menu. |
| A specific health check is genuinely too noisy (always). | Tune the check's state thresholds instead of silencing. |

## What silencing does NOT cover

Silencing is intentionally narrow. The following dispatch paths bypass the silencing check by design:

- **Manual or ad-hoc notifications** triggered outside the health-check and dependency-cascade loops. If you click **Send test notification** on one of your channels, that always sends.
- **Direct dispatches from third-party plugins** that bypass the platform's silencing check.
- **Notifications about resources not attached to the silencing record** - silencing is per-system. If an incident silences System A and System B starts failing, System B's notifications still fire.

If you flag a record as silenced and a notification keeps firing through what should be a silenced channel, check the delivery log (**Deliveries**) for the row and look at the dispatch source. The dispatcher for that channel probably does not consult the silencing check; the engineering side of the contract is documented in [Alert silencing (developer)](/checkstack/developer-guide/architecture/alert-silencing/).

## See also

- [Open and resolve an incident](/checkstack/user-guide/guides/open-and-resolve-incident/) - the suppress-on-incident workflow.
- [Schedule a maintenance window](/checkstack/user-guide/guides/schedule-maintenance/) - the suppress-on-maintenance workflow.
- [Notifications](/checkstack/user-guide/concepts/notifications/) - the underlying delivery model.
- [Alert silencing (developer)](/checkstack/developer-guide/architecture/alert-silencing/) - the engineering contract behind suppression.
