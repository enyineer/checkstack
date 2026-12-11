---
title: Problems
description: What a problem is, how it opens, recovers, flaps and closes, and what the problem page shows.
---

A problem is one thing going wrong, from the moment it starts until it is over. Features that detect trouble (such as failing checks, anomalies, breached objectives or disconnected satellites) report it as problems of their own kind. Checkstack keeps one problem for the whole episode instead of a stream of separate alerts, notifies you at its start and at its end, and keeps a permalink page with what was known at the time, even after the live data is gone.

## How a problem lives

A problem moves through four states:

| State | Meaning |
| --- | --- |
| **Open** | It is failing now. |
| **Recovering** | It passed again. It closes once it stayed healthy for its recovery time, unless it fails again first. |
| **Flapping** | It closed and came back soon after. It keeps coming back, so you are told once and not about each return. |
| **Closed** | It is over. |

Three rules decide when you are notified:

1. **Start.** The first failure opens the problem and you get one "opened" message.
2. **Recovery time.** When it passes again it is recovering. It closes after it stayed healthy for the recovery time (each kind sets its own; for a periodic check it is about two runs, between 2 and 30 minutes), and you get one "recovered" message. Failing again inside that time continues the same problem: no new message.
3. **Flapping.** If it fails again within an hour (or four times the recovery time, whichever is longer) after it closed, the same problem reopens as **Flapping** and you get one "flapping" message. You hear nothing more until it stayed healthy for 30 minutes (or three times the recovery time), then one "recovered".

So a check that keeps failing and recovering for hours sends four messages in all: "opened", "recovered", "flapping" and a final "recovered" that sums up how often it came back.

A problem that gets worse sends an "escalated" message. During a maintenance window or an incident with **Suppress notifications**, the problems they cover are silent: a problem that opens during the silence sends nothing for its whole life, and if the silence ends while it is still open you get one "still open" message. A problem announced before the silence still sends its "recovered" message.

## The problems page

**Problems** (`/problems`, under Incidents in the sidebar) lists every problem you can see. Switch between **Open**, **Closed** and **All**. The environment picker in the top bar narrows the list to that environment; problems not tied to an environment stay in the list and are marked **All environments**.

You only see problems about things you can read. Each kind decides what that means: a problem about a system needs read access to the system, a platform problem needs the matching admin access.

## The problem page

Every notification about a problem links to its page, `/problems/<id>`. It shows:

- **Status**: the current state in one sentence, how long it has lasted, the recovery time and, for a flapping problem, how often it came back.
- **What happened**: what was known when it opened next to what is known now (or when it closed).
- **Timeline**: every step, such as opened, passed again, came back and closed.
- **Linked**: objects linked to it, such as an incident.

With the right access, the header offers **Open incident** (a draft about the affected system, with the problem linked) and **Link to incident** (link it to an open incident). A linked problem's lifecycle shows on the incident timeline as internal updates.
- **Earlier occurrences**: earlier problems of the same thing.

## On the system page

A system's **Problems** tab lists what is failing on it right now (open, recovering and flapping problems of every kind you can read) and follows the environment picker. The tab shows only while something is open; its red badge counts the problems.

## Health check problems

A failing health check opens one problem per check, system and environment, after its failure thresholds are reached. Its page shows the failing run, each collector's error and failed assertions, when it opened next to now. The recovery time is set per assignment (Automatic is twice the check interval, between 2 and 30 minutes). See [health checks](/checkstack/user-guide/concepts/health-checks/#problems-and-recovery-time).

## Retention

Closed problems are kept for 180 days by default. An admin changes this under **Settings > Platform > Problems**. Open, recovering and flapping problems are never deleted. Deleting a system deletes its problems.

## Following problems by environment

When you follow a system or a group you can limit the follow to some environments. Open the Follow menu, choose **Only some** under **Environments** and tick the ones you want. **Also problems not tied to an environment** keeps problems that belong to no environment. See [notifications](/checkstack/user-guide/concepts/notifications/#environments).
