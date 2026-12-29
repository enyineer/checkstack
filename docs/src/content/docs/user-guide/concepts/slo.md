---
title: Service level objectives (SLOs)
description: Targets for how much of the time a system must be healthy, with the downtime they allow, what is left of it and what used it up.
---

A service level objective (SLO) is a reliability target for a system: "this system should be available at least 99.9% of the time over the last 30 days." Checkstack tracks each objective continuously, tells you how much of the allowed downtime is left, and warns you before the SLO is missed. SLOs turn the raw healthy/unhealthy readings from your [health checks](/checkstack/user-guide/concepts/health-checks/) into a single number you can hold a service to.

## The basics

An objective is defined by:

- A **system** it measures.
- A **target** percentage (for example `99.9`).
- A **window** in days (a rolling window, for example the last 30 days). The window always ends "now", so the objective is always evaluated against the most recent N days.
- Optionally, a **single health check** to measure. Leave it unset to measure the system's overall health across all its checks. An SLO of one check follows only the results of that check: another failing check, or an incident on the system, does not count.

Availability is computed from health state over the window: a system counts as "good" while it is healthy, and as "down" while it is degraded or unhealthy. Each outage is recorded as a downtime event that opens when the system goes down and closes when it recovers.

A system that nothing measures (it has no check, its checks are paused, or no result has arrived yet) is not down, so that time uses up no downtime. If you pause the only failing check, the outage ends there. When Checkstack cannot read the health for a moment, it leaves the recorded downtime as it is and tries again.

## Allowed downtime

The flip side of a target is the downtime it allows. A 99.9% target over 30 days permits roughly 43 minutes of downtime; other tools call that allowance the error budget.

- **Downtime left** is how much of it is not used yet. The bar shows the same number everywhere: a full bar means all of it is left, an empty bar with "0% left" means it is used up.
- **Pace** is how fast it is used. "Within pace" means it lasts for the whole period, "2.7 times too fast" means it is used 2.7 times faster than the period allows.

**When to warn** in the editor sets the colors of the SLO's page: **Warn at** and **Critical at** are the share of the allowed downtime that is used up when **Downtime left** turns yellow and red (defaults: 50% and 80%), **Used too fast at** is the pace that turns red (default: 5 times).

> [!TIP]
> Plenty of downtime left means you can take risks (ship, run maintenance). Little left and a fast pace mean you should wait with risky changes. That trade-off is the whole point of an SLO.

## Status

An SLO is always in one of these states. All but the first show on its system and on [Home](/checkstack/user-guide/concepts/home/):

| Status | Meaning |
|--------|---------|
| **On target** | The system was healthy for more of the period than the target asks. |
| **SLO at risk** | On target, but 20% or less of the allowed downtime is left. |
| **Losing time now** | The system is not healthy right now, and that time counts against this SLO. |
| **SLO missed** | The system was healthy for less of the period than the target asks. |

A missed SLO makes its system **Degraded**, never **Down**: it looks back over days, so the system can be fine right now. The system says why in one sentence, for example "Up 99.5% of the last 30 days, target 99.9%, measured by Checkout API health". **Down** always means that something is broken now, such as a failing health check or an open incident. Visitors of a public [status page](/checkstack/user-guide/concepts/status-pages/#what-visitors-see) do not see a missed SLO at all: it is your own target.

## Dependency-aware attribution

A system is often down only because something it depends on is down. Counting that against the system's own SLO punishes it for a failure it did not cause. Checkstack's SLOs are **dependency-aware**: each objective chooses whether downtime caused by a dependency counts.

- **Count all downtime** (default, `strict` in the API): every outage counts, whoever caused it. Use this for a user-facing promise where the cause does not matter.
- **Ignore outages of dependencies** (`self-only`): leave out downtime caused by an unhealthy [dependency](/checkstack/user-guide/concepts/systems-and-groups/). The outage is still recorded and attributed, but it does not use up this system's allowed downtime.

You can also name dependencies that never count, even when all other downtime does. **What used up the allowed downtime** on the SLO's page shows the minutes of the system itself and of each dependency, with a mark where the allowed downtime ends.

> [!NOTE]
> Attribution is decided as outages happen, and can split mid-outage: if a dependency goes down partway through an outage of the system itself, the remaining minutes count as caused by the dependency. When the dependency recovers first, the rest counts as downtime of the system again.

## Incident-forced downtime

An [incident](/checkstack/user-guide/concepts/incidents/) can force a system to
"degraded" or "unhealthy" with a health override, even while its health checks
still pass. That forced downtime is real, so it counts against the affected
system's SLOs (not those that measure one check) the same way a failed check does: while an incident override is
active, an open downtime event is recorded for each of the system's objectives
and uses up the allowed downtime, and the SLO reads **Losing time now**.

The event closes automatically when the override stops applying - when the
incident is resolved or deleted, or the override is cleared - as long as the
system's health checks are also healthy by then. Downtime is never
double-counted: if a health-check outage and an incident overlap, a single event
covers the period. And one cause can never close downtime the other is still
holding open - resolving an incident while checks are still failing leaves the
outage open, and checks recovering while an incident override is still active
does too.

Each downtime event records its cause (a failed health check or an incident) so
you can tell them apart in the downtime history.

## Notifications and history

- A missed or recovered SLO shows on [Home](/checkstack/user-guide/concepts/home/) and feeds the assistant's "what is wrong?" view.
- An SLO whose allowed downtime is used up opens an "SLO missed" [problem](/checkstack/user-guide/concepts/problems/) on its system. The problem page shows how much of the period the system was healthy, the target, the period and the downtime left. Followers of the system get one message when the SLO is missed and one when it has been on target again for an hour (the **SLO missed** alert type). Old downtime that leaves the period, or a change of the target or the period, ends the problem as well.
- A weekly **digest** (Mondays, 09:00 UTC) summarizes objectives across all systems: how many are missed, at risk and on target, plus the best and worst performers. To receive it, open **SLOs** and click **Follow** in the page header to follow the **SLO digest**. It arrives on your [notification](/checkstack/user-guide/concepts/notifications/) channels and follows your quiet hours and digest schedule. Only users who can read every SLO (the global SLO read rule) receive it, because the digest names systems across all objectives. Automations can also react to it through the `slo.weekly.digest` trigger.
- Each objective's page keeps a trend chart from daily snapshots, a downtime timeline, what used up the allowed downtime, and the days on target, so you can see reliability over time, not just right now.

## Managing SLOs

| Where to go | What you do there |
|-------------|-------------------|
| **Monitors > SLOs** (`/slos`) | One table of every objective: status, system, target, downtime left and pace, worst first. **New SLO** and the row actions (edit, delete) appear when you may manage all SLOs through your role, or manage the system through a team. Add `?system=<id>` to the URL to list one system's objectives. |
| **New SLO** (`/slos/new`) | The SLO editor for a new objective. Add `?system=<id>` to preselect the system. |
| **An objective's page** (`/slos/<id>`) | Drill into one objective: trend, downtime, its causes, days on target. The line under the title links to the system and the health check. **Edit SLO** in the header opens the editor. |
| **SLO editor** (`/slos/<id>/edit`) | The SLO editor for an existing objective. |
| **System page, SLOs tab** (`/systems/<id>/slos`) | The system's SLOs and the downtime they have left. **New SLO** in the system's header menu opens the editor with the system preselected. |

The **Monitors** landing page shows how many SLOs are missed. The old management URL, `/slos/config`, redirects to `/slos`, and `/slos?action=create` opens `/slos/new`.

### The SLO editor

The editor is one page with one **Save** bar at the bottom. Its sections follow the order you decide in:

1. **What to measure**: the system, and optionally one of its health checks. You cannot change these after you create the SLO, so the edit page shows them read-only.
2. **Target**: the target percentage and the period. The editor states the downtime the target allows, for example "about 43 minutes" for 99.9% over 30 days.
3. **Allowed downtime**: whether outages of dependencies and planned maintenance count, which dependencies never count, and when the page of the SLO warns.
4. **Ownership** (new SLOs only): an optional owning team. Without one, the SLO follows its system.

Collapse a section to see a one-line summary of it. Save is never disabled: if something is missing, the save bar lists it and pressing **Create SLO** or **Save changes** jumps to the field to fix. Ctrl or Cmd + S saves. A new SLO opens its own page after saving; an edit returns to the objective's page.

SLOs can also be declared in Git as a `SLO` entity kind, so you can manage them alongside the rest of your platform configuration. See the [GitOps entity kinds reference](/checkstack/user-guide/reference/gitops-kinds/).

## Who can see and change an SLO

An SLO follows the system it measures, so you do not grant access per objective. A team with any role on the system sees the system's SLOs. Creating, editing or deleting one needs the Editor role on the system (or a role that lets you manage all SLOs). Choosing an owning team when you create an SLO is optional. If the system is **Private**, its SLOs are hidden from everyone without a team role on it, whatever their global permissions. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#attached-things-follow-the-system).

## Where to go next

- **Availability source.** Read [Health checks](/checkstack/user-guide/concepts/health-checks/) to understand what feeds an objective.
- **Dependencies.** See [Systems and groups](/checkstack/user-guide/concepts/systems-and-groups/) for the dependency model behind "Ignore outages of dependencies".
- **React early.** Use [Automations](/checkstack/user-guide/concepts/automations/) to act when an SLO has little downtime left.
