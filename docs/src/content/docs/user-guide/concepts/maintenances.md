---
title: Maintenances
description: Scheduled downtime windows that suppress noise during planned work and signal upcoming changes to the team.
---

A Maintenance is a planned-downtime window attached to one or more systems. Unlike an [Incident](/checkstack/user-guide/concepts/incidents/), which records something that broke, a maintenance records something you are going to do (or are doing right now). It also doubles as a notification-suppression mechanism so on-call channels do not light up during expected disruption.

## What a maintenance is

Each maintenance carries:

- A **title** and an optional **description** of what work is planned.
- A **start time** and an **end time** that define the window.
- A **status** that progresses automatically as the window opens and closes.
- A list of **affected systems**.
- A timeline of **status updates** for human-readable progress notes.
- Optional **links** (change ticket, runbook, chat thread).
- A **Hold back alerts** switch.

Maintenances live under **Incidents > Maintenance** in the sidebar (`/maintenance`).

## The status windows

A maintenance moves through four statuses, driven by the configured start and end times:

```text
   +-----------+   start_at reached   +-------------+   end_at reached   +-----------+
   | scheduled |--------------------->| in_progress |------------------->| completed |
   +-----------+                      +-------------+                    +-----------+
        |                                   |
        |                                   v
        +-------------+   cancelled       +-----------+
                      +------------------>| cancelled |
                                          +-----------+
```

- **scheduled**: the window is in the future. The maintenance is announced but not yet "live".
- **in_progress**: `start_at` has passed and `end_at` has not. The maintenance is the current state of affairs.
- **completed**: `end_at` has passed without cancellation. The work is over.
- **canceled**: an operator canceled the maintenance before or during the window.

Status transitions are automated. A background job evaluates every minute and flips the status the moment the corresponding boundary is crossed. You can also force transitions manually (for example, completing early when work finishes ahead of schedule).

New times can put a window back to **scheduled**, with a "Maintenance rescheduled" entry on its timeline:

- You move the start of a running window to later. It stops holding back alerts at once and starts again at the new time.
- You move the start or end of a completed window to later than now. It runs again: within a minute if its start has passed, otherwise at its start.

Timeline entries from before the reschedule belong to the old times. Editing or deleting them, or deleting the "Maintenance rescheduled" entry itself, does not bring the old start or end back. To start a rescheduled window early, post an update with the status **In progress**.

A window that was closed early counts as maintenance only until it was closed. An SLO that leaves out maintenance counts an outage after that moment, even if the window was planned to last longer.

> [!NOTE]
> Maintenances are one-off windows. Checkstack does not bake in a "this maintenance recurs every Sunday at 02:00" concept. If you need recurring downtime windows, drive them from your own scheduler or [GitOps](/checkstack/user-guide/concepts/gitops/) pipeline that creates a new maintenance each time.

## Who is notified

People hear about a maintenance window when they follow it, one of its affected systems, a group those systems belong to, or every maintenance (the **Follow maintenance windows** button in the **Maintenance** list header), and have not muted it. Use the **Follow** button on a row of the list or in the maintenance page header to follow one maintenance window on its own. See [Notifications](/checkstack/user-guide/concepts/notifications/#who-gets-what-following).

## Send no notifications

Like incidents, maintenances have a **Hold back alerts** switch. The behavior is intentionally similar, with one important difference: the toggle is only active while the maintenance is `in_progress`. A scheduled maintenance does not pre-arm suppression; the silencing kicks in only when the window opens, and lifts the moment it closes.

When `in_progress` and `suppressNotifications = true`:

- Problems that start on the maintenance's affected systems during the window are silent for their whole life. One still open when the window ends sends one "still open" message; one announced before the window still sends its "recovered" message.
- Dependency cascade notifications from those systems are suppressed.

Notifications about the maintenance itself (started, ending soon, completed) are still delivered. Operators want to know that a window opened and closed even if everything else is silenced.

> [!TIP]
> The typical pattern: create the maintenance in `scheduled` state in advance, with Suppress notifications enabled. Followers see the announcement immediately. When the start time is reached, the maintenance moves to `in_progress` and the silencing engages automatically. At end time, it moves to `completed` and notifications resume.

## Interaction with health checks

Maintenances **do not pause** the underlying health checks. The probes still run; the results still flow into history; the platform's evaluator still sees the failures. What changes is the notification fan-out: the platform consults active maintenances before firing health-state-change notifications.

If you want to actually stop a check from running during a maintenance (because the work involves the check target being unreachable in a way that would pollute history), pause the check assignment from the health check editor's **Assignment** section (open it from the system's **Checks** tab). That is a separate setting from maintenances and is not driven by maintenance status.

## Maintenances vs incidents

Use a maintenance when:

- The disruption is planned.
- You know the start and end times.
- You want to suppress noise for the duration.

Use an incident when:

- Something broke unexpectedly.
- You do not know how long it will last.
- You need to track investigation and remediation steps.

The two can coexist. If a planned maintenance turns into an actual outage that exceeds the window, open an incident for the unexpected portion; the maintenance still records the original planned work.

## Affected systems

Attach the catalog systems the maintenance affects. This drives:

- Discoverability from the system page: the system's **Incidents** tab lists its maintenance windows, and an active window shows in the status banner (**Open maintenance**).
- The scope of notification suppression while the maintenance is `in_progress`.

### Who can work on a maintenance

A maintenance follows the systems it affects. A team with a role on **any** affected system can see it. A Responder (or higher) on any affected system can close it and post updates, and an Editor on any affected system can edit or delete it. You do not need an owning team on the maintenance. If every affected system is **Private**, the maintenance is hidden from callers with no team role on any of them. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#attached-things-follow-the-system).

## Where maintenances surface

A maintenance is visible from several places depending on its status:

- **Dashboards** can show the **Upcoming maintenance** widget (pin such a dashboard to Home to see it there), listing the soonest scheduled (not-yet-started) maintenance windows (up to a small cap, soonest first). Each row deep-links into the maintenance's detail page. The widget renders nothing when there is no upcoming work. In-progress windows show on Home's triage list instead, and a window on your systems that starts within a day appears under **Your tasks** on Home.
- **The system page** lists upcoming and active maintenances on its **Incidents** tab (`/systems/<id>/incidents?kind=maintenance`).
- **Incidents > Maintenance** (`/maintenance`) shows every window, past and future, with status filtering.

## Links

Standard link slots, identical to incidents: free-form URL labels for change tickets, runbooks, chat threads, or anything else worth attaching. The maintenance page has a **Links** section for managing them; each change saves immediately.

## Maintenances and integrations

The lifecycle events (created, status changed, completed, canceled) flow through the integration system the same way incident events do. You can mirror them to a Slack channel, a status page, or any HTTP webhook. See [Integrations](/checkstack/user-guide/concepts/integrations/).

## Mass actions

The maintenances list supports acting on many windows at once. Select rows with
the leading checkboxes (or use "Select all"), then use the toolbar to:

- **Mass complete**: close every selected, still-open window early (status ->
  `completed`). Windows already completed or canceled are skipped.
- **Mass delete**: permanently delete the selected maintenances. This is
  destructive and asks for confirmation first.

You can only select maintenances you are allowed to manage: a checkbox appears
only on rows you can act on, so a team-scoped member sees checkboxes only for the
windows their team manages. After a mass action, Checkstack shows a short
summary such as "3 completed, 1 skipped" - a skipped entry is one that no longer
qualified (already completed/canceled, deleted, or not yours to manage).

## UI tour

| Where to go | What you do there |
|-------------|-------------------|
| **Home** | Active windows in the system's row, and windows starting within a day under **Your tasks**. The **Upcoming maintenance** dashboard widget lists the soonest scheduled ones. |
| **Maintenance** (`/maintenance`) | One list for everyone: status, title, systems and the window with its length. Filter by status, show completed windows, or add `?system=<id>` to list one system's windows. If you may manage maintenance you also get **Create maintenance**, the row actions and the checkboxes for mass complete / mass delete. The old `/maintenance/config` URL redirects here. |
| **Schedule maintenance** (`/maintenance/new`) | Create one on the editor page. Pick the time window, attach systems, decide on suppression. |
| **Maintenance page** (`/maintenance/<id>`) | Complete, post updates, manage links, and restrict team access - all self-persisting. **Edit** opens the editor page (`/maintenance/<id>/edit`) for the fields that save together (title, schedule, affected systems, suppression). |
| **System page, Incidents tab** | See the upcoming and active maintenances for this system. **Schedule maintenance** in the system's header menu creates one with the system preselected. |

## Where to go next

- **Hands-on.** Walk through [Schedule a maintenance window](/checkstack/user-guide/guides/schedule-maintenance/).
- **Silencing.** Read [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) for the suppress-notifications mechanics.
- **Unplanned counterpart.** [Incidents](/checkstack/user-guide/concepts/incidents/) cover the same shape for unplanned work.
- **Forwarding outside.** [Integrations](/checkstack/user-guide/concepts/integrations/) can post maintenance events to your status page or chat.
