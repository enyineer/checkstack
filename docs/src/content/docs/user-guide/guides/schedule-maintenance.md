---
title: "Schedule a maintenance window"
description: "Schedule a planned maintenance window for one or more systems, suppress alert noise during the window, and post updates as work progresses."
---

A maintenance window is a planned, scheduled disruption: a database backup that takes a service offline for ten minutes, a deploy that bounces an API, a hardware swap. This walkthrough schedules a window, attaches affected systems, controls the notification noise during the window, and resolves it cleanly when done.

Worked example: scheduling a weekly database backup window every Sunday from 02:00 UTC to 04:00 UTC.

For the underlying model, see [Maintenances](/checkstack/user-guide/concepts/maintenances/).

## 1. Open the Maintenance page

In the sidebar, open **Incidents**, then **Maintenance** (`/maintenance`). The page lists every scheduled, in-progress, and completed maintenance with title, time range, and affected systems.

## 2. Create the maintenance

1. Click **Schedule maintenance** in the page header. The editor opens as its own page (`/maintenance/new`). To start from one system instead, open the system's page and pick **Schedule maintenance** from its header menu; the system is then preselected (`/maintenance/new?system=<id>`).
2. Fill in the sections, top to bottom:
   - **What** - a short, descriptive **Title** (for example `Weekly DB backup window`) and an optional **Description** with context for on-call: what is happening, what to expect, who is responsible. Type `#` in the description to link another incident or maintenance.
   - **When** - the **Start** and the **Duration** (chips for 30 minutes, 1 hour, 2 hours, 4 hours and 1 day, or any value). The **End** follows from the duration, or pick an exact end; it must be after the start. Moving the start keeps the duration. **Start now** starts the window right away. A new window starts at the first quarter hour at least one hour from now and lasts one hour. A preview line reads the window back in words, for example `Tomorrow 02:00 to 04:00 (2 hours)`.
   - **Affected systems** - every system this window touches. At least one is required. You are offered the systems you may schedule maintenance for.
   - **Ownership** - an optional owning team. Teams that manage the affected systems manage the window anyway.

For the worked example:

- Title: `Weekly DB backup window`
- Start: next Sunday at 02:00 UTC
- End: same day at 04:00 UTC
- Affected systems: `Payments DB`, `Reporting DB`, `Auth DB`

## 3. Decide whether to send notifications

While the maintenance is `in_progress` (between the start and end times), the affected systems are likely to flip into `degraded` or `unhealthy`. Each flip would normally fire a notification.

In the **Notifications** section, turn on **Suppress notifications** if you do not want followers to receive a separate alert for every flip during the window.

> [!NOTE]
> Suppression kicks in only when the maintenance is `in_progress`. Maintenances in `scheduled` (waiting to start) or `completed` (already ended) do not silence anything. See [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) for the full silencing contract.

## 4. Save

Click **Schedule maintenance** in the save bar at the bottom of the page (or press Ctrl or Cmd + S). If something is missing, the save bar lists it under **Fix before saving** and Save jumps to the first field to fix instead. The save bar also reads back what the save will do. Once saved, the maintenance's page opens. The maintenance lands with status `scheduled`. It will transition to `in_progress` automatically at the start time and to `completed` at the end time.

Each affected system's page now lists the window on its **Incidents** tab (`/systems/<id>/incidents?kind=maintenance`). On Home, the window appears under **Your tasks** for people whose systems it touches once it starts within a day.

> [!NOTE]
> The editor carries only the fields that save together (title, description, schedule, affected systems, and notification suppression). To change them later, click **Edit** on the maintenance's page (or the row's edit action in the list), which opens `/maintenance/<id>/edit`. Status updates, links, and team access are living data that you manage on the maintenance's page (`/maintenance/<id>`); each change there saves immediately.

## 5. Recurring vs one-off windows

Checkstack treats every maintenance as a single window. A "recurring weekly backup" is not modeled as a recurrence rule; it is one window per occurrence.

Two ways to handle this:

- **Author each occurrence by hand** - fine for ad-hoc work or rare recurrences. Click **Schedule maintenance** each time.
- **Author each occurrence via GitOps** - declare the next occurrence in a YAML file in your GitOps-managed repo and the reconciler creates it on push. Useful for a stable schedule. See [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/) for the descriptor schema.

> [!TIP]
> If you find yourself authoring the same window every week by hand, switch to GitOps. The reconciler diffs declared windows against persisted ones, so re-pushing the same YAML is a no-op.

## 6. Post updates as work progresses

Just like incidents, maintenances have a status timeline. Post updates from the maintenance's page:

1. Open the maintenance (click it in the list).
2. In the **Status updates** section, click **Add update**.
3. Fill in:
   - **Update message** - what is happening or what changed.
   - **Change status** - optional; transition to the next state.

Typical timeline for the backup window example:

1. (Auto-transition to `in_progress` at 02:00 UTC.)
2. Update: "Backup started. Payments DB is taking the write lock for the next 20 minutes."
3. Update with status `monitoring`: "Backup completed at 02:42. Watching for slow queries on the warm cache."
4. (Auto-transition to `completed` at 04:00 UTC, or post a manual `completed` update earlier if you finished ahead of schedule.)

Each update is its own timeline entry. Followers (people who follow the maintenance, one of its systems, a group those systems belong to, or every maintenance) receive a notification for each one (unless suppression is on, in which case only the maintenance's own updates are still sent - see step 3).

## 7. Cancel or extend

If plans change:

- **Cancel** - delete the maintenance from the list. It moves to the trash and no longer silences anything.
- **Extend** - edit the maintenance, push out the end time, save. If the window is already `in_progress`, extending keeps suppression active until the new end time.
- **Reschedule** - edit start and end. If the window is already running, moving its start to later puts it back to `scheduled`: suppression lifts at once and comes back at the new start.
- **Reopen** - edit a completed window so that it ends in the future. It runs again.

## 8. Resolve the window

When the work is done:

- Let the end time pass naturally - Checkstack auto-transitions to `completed`.
- Or post a `completed` status update if you finished early. Suppression lifts immediately on transition.

The window now shows as completed on each affected system's **Incidents** tab.

## 9. Manage access

By default, anyone with `maintenance.maintenance.read` (**View maintenance**) can see this window, except one that is linked only to private systems they cannot read. Closing a window and posting updates needs **Respond to maintenance** (`maintenance.maintenance.operate`); scheduling, editing and deleting needs **Manage maintenance** (`maintenance.maintenance.manage`). Internal updates are visible to holders of `maintenance-internal.read` and to managers. Restrict it via the **Who can manage this** editor (with **Private** on) on the maintenance's page if it should only be visible to a specific team.

## See also

- [Maintenances](/checkstack/user-guide/concepts/maintenances/) - the underlying model.
- [Silence alerts](/checkstack/user-guide/guides/silence-alerts/) - rules for suppression during incidents and maintenances.
- [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/) - declaring maintenances as YAML for recurring schedules.
